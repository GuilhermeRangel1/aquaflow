"use client";

import { type FormEvent, useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Brand, ThemeToggle } from "../../components/brand";
import { ConsumptionClassificationCard } from "./consumption-classification-card";
import { WaterCostCard } from "./water-cost-card";
import { MLTrainingView } from "./ml-training";
import { ResidentMeterAnalysis } from "./resident-meter-analysis";
import { TelemetryView } from "./telemetry-view";
import {
  orderHoursFromMidnight,
  resolveActivePropertyId,
  resolveDashboardRoute,
} from "./dashboard-state.mjs";

type Property = {
  id: string;
  name: string;
  address: string | null;
  timezone: string;
  notification_threshold_liters: number | null;
  continuous_flow_threshold_liters_minute: number;
  continuous_flow_duration_minutes: number;
  late_reading_window_days: number;
};
type PropertyPatch = Pick<
  Property,
  | "name"
  | "address"
  | "continuous_flow_threshold_liters_minute"
  | "continuous_flow_duration_minutes"
  | "late_reading_window_days"
>;
type PropertySettingsDraft = {
  name: string;
  address: string;
  flowThreshold: string;
  flowDuration: string;
  lateWindow: string;
};
type Device = {
  id: string;
  description: string | null;
  property_id: string;
  serial_number: string;
  name: string;
  expected_interval_seconds: number;
  last_seen_at: string | null;
};
type DeviceReading = {
  id: string;
  event_id: string;
  recorded_at: string;
  received_at: string;
  cumulative_volume_liters: number | string | null;
  flow_rate_liters_minute: number | string | null;
  quality: string;
  battery_percent: number | null;
  signal_dbm: number | null;
  firmware_version: string | null;
};
type DeviceReadings = { items: DeviceReading[]; cursor: string | null; has_more: boolean };
type DeviceHealth = {
  connectivity: "online" | "offline" | "never_connected";
  last_seen_at: string | null;
  latest_reading: DeviceReading | null;
};
type Bucket = {
  bucket_start: string;
  volume_liters: number;
  ml_flagged_liters: number | null;
  sample_count: number;
};
type Consumption = {
  items: Bucket[];
  summary: {
    total_volume_liters: number;
    valid_interval_count: number;
    previous_period_total_volume_liters: number | null;
    change_volume_liters: number | null;
    change_percent: number | null;
  };
};
type Alert = {
  device_name?: string | null;
  id: string;
  device_id: string;
  detector_type: string;
  severity: "low" | "medium" | "high";
  reason: string;
  status: "open" | "acknowledged" | "resolved" | "false_positive";
  evidence: Record<string, unknown>;
  detected_at: string;
  window_start: string;
  window_end: string;
};
type DashboardRefresh = { checked_at: string };
type ApiError = { code?: string; message?: string; detail?: { code?: string; message?: string } };

const SUCCESS_NOTICE_DURATION_MS = 3_000;

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`/api/backend/${path}`, {
    ...init,
    headers: { "Content-Type": "application/json", ...init?.headers },
    cache: "no-store",
  });
  const data = (await response.json().catch(() => ({}))) as T & ApiError;
  if (!response.ok) {
    if (response.status === 401) window.dispatchEvent(new Event("aquaflow:unauthorized"));
    throw new Error(
      data.message ?? data.detail?.message ?? "Não foi possível concluir a solicitação.",
    );
  }
  return data;
}

function PropertyPicker({
  properties,
  selectedId,
  onChange,
}: {
  properties: Property[];
  selectedId: string;
  onChange: (id: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const pickerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const selected = properties.find((property) => property.id === selectedId);
  const listId = useId();

  useEffect(() => {
    if (!open) return;

    const closeOnOutsidePointer = (event: PointerEvent) => {
      if (!pickerRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      triggerRef.current?.focus();
    };

    document.addEventListener("pointerdown", closeOnOutsidePointer);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutsidePointer);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [open]);

  return (
    <div className="shell-property-picker" ref={pickerRef}>
      <span className="shell-property-picker__label">Sua casa</span>
      <button
        ref={triggerRef}
        type="button"
        className="shell-property-picker__trigger"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => setOpen((current) => !current)}
      >
        <span className="shell-property-picker__current">
          {selected?.name ?? "Selecione uma casa"}
        </span>
        <svg aria-hidden="true" viewBox="0 0 20 20">
          <path d="m5.5 7.5 4.5 4.5 4.5-4.5" />
        </svg>
      </button>
      {open && (
        <div
          className="shell-property-picker__menu"
          id={listId}
          role="menu"
          aria-label="Propriedades"
        >
          {properties.map((property) => {
            const isSelected = property.id === selectedId;
            return (
              <button
                key={property.id}
                type="button"
                role="menuitemradio"
                aria-checked={isSelected}
                className={`shell-property-picker__option${isSelected ? " shell-property-picker__option--selected" : ""}`}
                onClick={() => {
                  onChange(property.id);
                  setOpen(false);
                  triggerRef.current?.focus();
                }}
              >
                <span className="shell-property-picker__option-copy">
                  <span>{property.name}</span>
                  {isSelected && <small>Selecionada</small>}
                </span>
                <span className="shell-property-picker__check" aria-hidden="true">
                  {isSelected ? "✓" : ""}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default function Dashboard() {
  const router = useRouter();
  const [view, setView] = useState<
    "overview" | "meters" | "alerts" | "settings" | "training" | "telemetry"
  >("overview");
  const [selectedDeviceId, setSelectedDeviceId] = useState<string | null>(null);
  const [properties, setProperties] = useState<Property[]>([]);
  const [devices, setDevices] = useState<Device[]>([]);
  const [deviceHealth, setDeviceHealth] = useState<Record<string, DeviceHealth>>({});
  const [deviceReadings, setDeviceReadings] = useState<DeviceReading[]>([]);
  const [readingsDeviceId, setReadingsDeviceId] = useState<string | null>(null);
  const [deviceReadingsLoading, setDeviceReadingsLoading] = useState(false);
  const [deviceReadingsError, setDeviceReadingsError] = useState("");
  const [alerts, setAlerts] = useState<Alert[]>([]);
  const [alertsLoading, setAlertsLoading] = useState(false);
  const [alertVisibleLimit, setAlertVisibleLimit] = useState(5);
  const [alertsCursor, setAlertsCursor] = useState<string | null>(null);
  const [alertsHasMore, setAlertsHasMore] = useState(false);
  const [loadingMoreAlerts, setLoadingMoreAlerts] = useState(false);
  const [selectedId, setSelectedId] = useState("");
  const [selectedAlertId, setSelectedAlertId] = useState<string | null>(null);
  const [periodDays, setPeriodDays] = useState<1 | 7 | 30 | 90>(30);
  const [consumption, setConsumption] = useState<Consumption | null>(null);
  const [loadedPeriod, setLoadedPeriod] = useState(periodDays);
  const [consumptionFailed, setConsumptionFailed] = useState(false);
  const consumptionPending = !consumptionFailed && (!consumption || loadedPeriod !== periodDays);
  const detailHours = periodDays * 24;
  const [hourlyConsumption, setHourlyConsumption] = useState<Consumption | null>(null);
  const [hourlyWindowEnd, setHourlyWindowEnd] = useState<number | null>(null);
  const [hourlyConsumptionError, setHourlyConsumptionError] = useState("");
  const [dashboardRefresh, setDashboardRefresh] = useState<DashboardRefresh | null>(null);
  const [meterListUpdatedAt, setMeterListUpdatedAt] = useState("");
  const [alertListUpdate, setAlertListUpdate] = useState<{ propertyId: string; at: string } | null>(
    null,
  );
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [successNotice, setSuccessNotice] = useState("");
  const [newProperty, setNewProperty] = useState("");
  const [creatingProperty, setCreatingProperty] = useState(false);
  const [propertyCreationError, setPropertyCreationError] = useState("");
  const [newDevice, setNewDevice] = useState("");
  const [newDeviceDescription, setNewDeviceDescription] = useState("");
  const [newSerial, setNewSerial] = useState("");
  const [provisioned, setProvisioned] = useState<{ deviceId: string; key: string } | null>(null);
  const [deviceNotice, setDeviceNotice] = useState<{
    kind: "success" | "error";
    message: string;
    createdDeviceId?: string;
  } | null>(null);
  const [keyCopyStatus, setKeyCopyStatus] = useState<"idle" | "copied" | "error">("idle");
  const [provisioning, setProvisioning] = useState(false);
  const [editingDeviceId, setEditingDeviceId] = useState("");
  const [editingDeviceName, setEditingDeviceName] = useState("");
  const [editingDeviceDescription, setEditingDeviceDescription] = useState("");
  const [editingDeviceInterval, setEditingDeviceInterval] = useState("300");
  const [deviceActionId, setDeviceActionId] = useState("");
  const retireDialog = useRef<HTMLDialogElement>(null);
  const [alertActionId, setAlertActionId] = useState("");
  const [alertNotice, setAlertNotice] = useState("");
  const [alertFilter, setAlertFilter] = useState<"open" | "acknowledged" | "resolved" | "all">(
    "open",
  );
  const [isAdmin, setIsAdmin] = useState(false);
  const [showDeviceForm, setShowDeviceForm] = useState(false);
  const [showPropertyForm, setShowPropertyForm] = useState(false);
  const selected = properties.find((item) => item.id === selectedId);
  const selectedAlert = alerts.find((alert) => alert.id === selectedAlertId);
  const selectedAlertDevice = selectedAlert
    ? (selectedAlert.device_name ??
      devices.find((device) => device.id === selectedAlert.device_id)?.name ??
      "Medidor não identificado")
    : "Medidor";
  const selectedDevices = useMemo(
    () => devices.filter((item) => item.property_id === selectedId),
    [devices, selectedId],
  );
  const metersWithReadings = selectedDevices.filter((device) => device.last_seen_at).length;
  const selectedDevice = selectedDevices.find((item) => item.id === selectedDeviceId);
  const openAlertCount = alerts.filter((alert) => alert.status === "open").length;
  const acknowledgedAlertCount = alerts.filter((alert) => alert.status === "acknowledged").length;
  const activeAlertCount = openAlertCount + acknowledgedAlertCount;
  const visibleAlerts = alerts.filter(
    (alert) => alertFilter === "all" || alert.status === alertFilter,
  );
  const firstActiveAlert = alerts.find(
    (alert) => alert.status === "open" || alert.status === "acknowledged",
  );
  const changePercent = consumption?.summary.change_percent;
  const comparison =
    changePercent == null
      ? "Sem dados para comparar com o período anterior"
      : changePercent === 0
        ? "Mesmo consumo que no período anterior"
        : `${Math.abs(changePercent).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}% a ${changePercent > 0 ? "mais" : "menos"} que no período anterior`;

  const load = useCallback(async (propertyId?: string) => {
    setLoading(true);
    setError("");
    try {
      const [propertyResult, deviceResult, account] = await Promise.all([
        api<{ items: Property[] }>("properties"),
        api<{ items: Device[] }>("devices"),
        api<{ is_admin: boolean }>("auth/me"),
      ]);
      setIsAdmin(account.is_admin === true);
      setProperties(propertyResult.items);
      setDevices(deviceResult.items);
      const availableIds = propertyResult.items.map((property) => property.id);
      setSelectedId((currentId) => resolveActivePropertyId(propertyId, currentId, availableIds));
      if (availableIds.length === 0) {
        setView((current) =>
          current === "training" || current === "telemetry" ? current : "settings",
        );
        setConsumption(null);
        setAlerts([]);
        setAlertVisibleLimit(5);
        setAlertsCursor(null);
        setAlertsHasMore(false);
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Falha ao carregar os dados.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const syncView = () => {
      const params = new URLSearchParams(window.location.search);
      const route = resolveDashboardRoute(params.get("view"), params.get("device"));
      setView(route.view);
      setSelectedDeviceId(route.selectedDeviceId);
      setSelectedAlertId(params.get("alert"));
    };
    syncView();
    window.addEventListener("popstate", syncView);
    return () => window.removeEventListener("popstate", syncView);
  }, []);
  useEffect(() => {
    const timer = window.setTimeout(() => {
      void load();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [load]);
  useEffect(() => {
    const redirect = () => router.replace("/");
    window.addEventListener("aquaflow:unauthorized", redirect);
    return () => window.removeEventListener("aquaflow:unauthorized", redirect);
  }, [router]);
  useEffect(() => {
    if (!selectedId || loading || view !== "overview") return;
    let cancelled = false;
    let timer: number | undefined;
    const refresh = () => {
      const end = new Date();
      const start = new Date(end.getTime() - periodDays * 24 * 60 * 60 * 1000);
      const params = new URLSearchParams({
        start: start.toISOString(),
        end: end.toISOString(),
        granularity: periodDays === 1 ? "hour" : "day",
        include_ml_flagged: "true",
      });
      api<Consumption>(`properties/${selectedId}/consumption?${params}`)
        .then((result) => {
          if (!cancelled) {
            setConsumption(result);
            setLoadedPeriod(periodDays);
            setConsumptionFailed(false);
          }
        })
        .catch((caught: unknown) => {
          if (!cancelled) {
            setConsumptionFailed(true);
            setError(caught instanceof Error ? caught.message : "Falha ao carregar consumo.");
          }
        })
        .finally(() => {
          if (!cancelled) timer = window.setTimeout(refresh, 30_000);
        });
    };
    refresh();
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [selectedId, loading, periodDays, view]);
  useEffect(() => {
    if (!selectedId || loading || view !== "overview") return;
    let cancelled = false;
    const refreshDashboard = () =>
      api<DashboardRefresh>(`properties/${selectedId}/dashboard-health`)
        .then((result) => {
          if (!cancelled) setDashboardRefresh(result);
        })
        .catch(() => undefined);
    void refreshDashboard();
    const timer = window.setInterval(refreshDashboard, 30_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [selectedId, loading, view]);
  useEffect(() => {
    if (!selectedId || loading || view !== "overview") return;
    let cancelled = false;
    const refreshHourlyConsumption = () => {
      const now = Date.now();
      const localMinutes = new Intl.DateTimeFormat("pt-BR", {
        timeZone: selected?.timezone ?? "UTC",
        minute: "numeric",
      }).format(now);
      const end = new Date(Math.floor(now / 60_000) * 60_000 - Number(localMinutes) * 60_000);
      const start = new Date(end.getTime() - detailHours * 60 * 60 * 1000);
      const params = new URLSearchParams({
        start: start.toISOString(),
        end: end.toISOString(),
        granularity: "hour",
        limit: "2000",
        include_ml_flagged: "true",
      });
      (async () => {
        const items: Bucket[] = [];
        let result: Consumption & { cursor?: string | null; has_more?: boolean };
        do {
          result = await api<Consumption & { cursor?: string | null; has_more?: boolean }>(
            `properties/${selectedId}/consumption?${params}`,
          );
          items.push(...result.items);
          if (result.has_more && result.cursor) params.set("cursor", result.cursor);
          else break;
        } while (!cancelled);
        return { ...result, items };
      })()
        .then((result) => {
          if (!cancelled) {
            setHourlyConsumption(result);
            setHourlyWindowEnd(end.getTime());
            setHourlyConsumptionError("");
          }
        })
        .catch((caught: unknown) => {
          if (!cancelled)
            setHourlyConsumptionError(
              caught instanceof Error ? caught.message : "Não foi possível carregar este gráfico.",
            );
        });
    };
    void refreshHourlyConsumption();
    const timer = window.setInterval(refreshHourlyConsumption, 5 * 60_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [selectedId, selected?.timezone, loading, view, detailHours]);
  useEffect(() => {
    if (view !== "meters" || selectedDevices.length === 0) return;
    let cancelled = false;
    let timer: number | undefined;
    const refreshHealth = async () => {
      try {
        const results = await Promise.all(
          selectedDevices.map(async (device) => {
            const health = await api<DeviceHealth>(`devices/${device.id}/health`);
            return [device.id, health] as const;
          }),
        );
        if (!cancelled) {
          setDeviceHealth((previous) => ({ ...previous, ...Object.fromEntries(results) }));
          setMeterListUpdatedAt(new Date().toISOString());
        }
      } catch (caught: unknown) {
        if (!cancelled)
          setError(caught instanceof Error ? caught.message : "Falha ao consultar os medidores.");
      } finally {
        if (!cancelled) timer = window.setTimeout(refreshHealth, 5_000);
      }
    };
    void refreshHealth();
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [view, selectedDevices]);
  useEffect(() => {
    if (view !== "meters" || !selectedDeviceId) return;
    let cancelled = false;
    let timer: number | undefined;
    setDeviceReadings([]);
    setDeviceReadingsError("");
    setDeviceReadingsLoading(true);
    const refreshReadings = async () => {
      try {
        const result = await api<DeviceReadings>(`devices/${selectedDeviceId}/readings?limit=100`);
        if (!cancelled) {
          setDeviceReadings(result.items);
          setReadingsDeviceId(selectedDeviceId);
          setDeviceReadingsError("");
          setMeterListUpdatedAt(new Date().toISOString());
        }
      } catch (caught: unknown) {
        if (!cancelled)
          setDeviceReadingsError(
            caught instanceof Error ? caught.message : "Não foi possível carregar as leituras.",
          );
      } finally {
        if (!cancelled) {
          setDeviceReadingsLoading(false);
          timer = window.setTimeout(refreshReadings, 5_000);
        }
      }
    };
    void refreshReadings();
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [view, selectedDeviceId]);
  useEffect(() => {
    if (!selectedId || loading) return;
    let cancelled = false;
    setAlerts([]);
    setAlertsLoading(true);
    setAlertVisibleLimit(5);
    setAlertsCursor(null);
    setAlertsHasMore(false);
    api<{ items: Alert[]; cursor: string | null; has_more: boolean }>(
      `properties/${selectedId}/alerts?limit=200`,
    )
      .then((alertResult) => {
        if (!cancelled) {
          setAlerts(alertResult.items);
          setAlertListUpdate({ propertyId: selectedId, at: new Date().toISOString() });
          setAlertsLoading(false);
          setAlertsCursor(alertResult.cursor);
          setAlertsHasMore(alertResult.has_more);
        }
      })
      .catch((caught: unknown) => {
        if (!cancelled) {
          setAlertsLoading(false);
          setError(caught instanceof Error ? caught.message : "Falha ao carregar alertas.");
        }
      });
    return () => {
      cancelled = true;
    };
  }, [selectedId, loading]);

  async function createProperty(event: FormEvent) {
    event.preventDefault();
    if (!newProperty.trim() || creatingProperty) return;
    setCreatingProperty(true);
    setPropertyCreationError("");
    try {
      const result = await api<Property>("properties", {
        method: "POST",
        body: JSON.stringify({ name: newProperty.trim() }),
      });
      setNewProperty("");
      setShowPropertyForm(false);
      window.history.replaceState({}, "", "/dashboard");
      setView("overview");
      await load(result.id);
      setSuccessNotice(`${result.name} foi adicionada. Agora você pode cadastrar um medidor.`);
    } catch (caught) {
      setPropertyCreationError(
        caught instanceof Error ? caught.message : "Não foi possível adicionar esta propriedade.",
      );
    } finally {
      setCreatingProperty(false);
    }
  }

  useEffect(() => {
    if (deviceNotice?.kind !== "success") return;
    const timer = window.setTimeout(() => {
      setDeviceNotice((current) => (current === deviceNotice ? null : current));
    }, SUCCESS_NOTICE_DURATION_MS);
    return () => window.clearTimeout(timer);
  }, [deviceNotice]);

  useEffect(() => {
    if (!successNotice) return;
    const timer = window.setTimeout(() => setSuccessNotice(""), SUCCESS_NOTICE_DURATION_MS);
    return () => window.clearTimeout(timer);
  }, [successNotice]);

  useEffect(() => {
    if (!alertNotice) return;
    const timer = window.setTimeout(() => setAlertNotice(""), SUCCESS_NOTICE_DURATION_MS);
    return () => window.clearTimeout(timer);
  }, [alertNotice]);

  async function createDevice(event: FormEvent) {
    event.preventDefault();
    if (!selectedId || !newDevice.trim() || !newSerial.trim()) return;
    setProvisioning(true);
    setDeviceNotice(null);
    try {
      const result = await api<Device & { device_key: string }>("devices", {
        method: "POST",
        body: JSON.stringify({
          property_id: selectedId,
          name: newDevice.trim(),
          description: newDeviceDescription.trim() || null,
          serial_number: newSerial.trim(),
        }),
      });
      setProvisioned({ deviceId: result.id, key: result.device_key });
      setKeyCopyStatus("idle");
      setNewDevice("");
      setNewDeviceDescription("");
      setNewSerial("");
      await load(selectedId);
      setShowDeviceForm(false);
      setDeviceNotice({
        kind: "success",
        message: "Medidor adicionado",
        createdDeviceId: result.id,
      });
      openMeter(result);
    } catch (caught) {
      setDeviceNotice({
        kind: "error",
        message: caught instanceof Error ? caught.message : "Não foi possível adicionar o medidor.",
      });
    } finally {
      setProvisioning(false);
    }
  }

  function beginDeviceEdit(device: Device) {
    setEditingDeviceId(device.id);
    setEditingDeviceName(device.name);
    setEditingDeviceDescription(device.description ?? "");
    setEditingDeviceInterval(String(device.expected_interval_seconds));
    setDeviceNotice(null);
  }

  async function saveDevice(event: FormEvent, device: Device) {
    event.preventDefault();
    const interval = Number(editingDeviceInterval);
    if (
      !editingDeviceName.trim() ||
      !Number.isInteger(interval) ||
      interval < 5 ||
      interval > 86400
    ) {
      setDeviceNotice({
        kind: "error",
        message: "Informe um nome e um intervalo entre 5 e 86.400 segundos.",
      });
      return;
    }
    setDeviceActionId(device.id);
    setDeviceNotice(null);
    try {
      const updated = await api<Device>(`devices/${device.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          name: editingDeviceName.trim(),
          description: editingDeviceDescription.trim() || null,
          expected_interval_seconds: interval,
        }),
      });
      setDevices((current) => current.map((item) => (item.id === updated.id ? updated : item)));
      setEditingDeviceId("");
      setDeviceNotice({ kind: "success", message: `${updated.name} foi atualizado.` });
    } catch (caught) {
      setDeviceNotice({
        kind: "error",
        message: caught instanceof Error ? caught.message : "Não foi possível atualizar o medidor.",
      });
    } finally {
      setDeviceActionId("");
    }
  }

  async function retireDevice(device: Device) {
    setDeviceActionId(device.id);
    setDeviceNotice(null);
    try {
      await api<void>(`devices/${device.id}`, { method: "DELETE" });
      setProvisioned((current) => (current?.deviceId === device.id ? null : current));
      setDevices((current) => current.filter((item) => item.id !== device.id));
      if (selectedDeviceId === device.id) {
        setSelectedDeviceId(null);
        window.history.replaceState({}, "", "/dashboard?view=meters");
      }
      setDeviceHealth((current) => {
        const next = { ...current };
        delete next[device.id];
        return next;
      });
      if (editingDeviceId === device.id) setEditingDeviceId("");
      setDeviceNotice({
        kind: "success",
        message: `${device.name} foi retirado. O histórico foi preservado.`,
      });
    } catch (caught) {
      setDeviceNotice({
        kind: "error",
        message: caught instanceof Error ? caught.message : "Não foi possível retirar o medidor.",
      });
    } finally {
      setDeviceActionId("");
    }
  }

  async function updateAlert(alert: Alert, action: "acknowledge" | "resolve" | "false-positive") {
    setAlertActionId(alert.id);
    setAlertNotice("");
    try {
      const updated = await api<Alert>(`alerts/${alert.id}/${action}`, { method: "POST" });
      setAlerts((current) => current.map((item) => (item.id === updated.id ? updated : item)));
      setAlertNotice(
        action === "acknowledge"
          ? "Alerta reconhecido."
          : action === "resolve"
            ? "Alerta resolvido."
            : "Alerta marcado como falso positivo.",
      );
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Não foi possível atualizar o alerta.");
    } finally {
      setAlertActionId("");
    }
  }

  async function loadMoreAlerts() {
    if (alertVisibleLimit < visibleAlerts.length) {
      setAlertVisibleLimit((current) => current + 5);
      return;
    }
    if (!alertsHasMore || !alertsCursor || !selectedId) return;
    setLoadingMoreAlerts(true);
    try {
      const page = await api<{ items: Alert[]; cursor: string | null; has_more: boolean }>(
        `properties/${selectedId}/alerts?limit=200&cursor=${encodeURIComponent(alertsCursor)}`,
      );
      setAlerts((current) => [...current, ...page.items]);
      setAlertsCursor(page.cursor);
      setAlertsHasMore(page.has_more);
      setAlertVisibleLimit((current) => current + 5);
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Não foi possível carregar mais alertas.",
      );
    } finally {
      setLoadingMoreAlerts(false);
    }
  }

  async function copyDeviceKey() {
    if (!provisioned) return;
    try {
      await navigator.clipboard.writeText(provisioned.key);
      setKeyCopyStatus("copied");
    } catch {
      setKeyCopyStatus("error");
    }
  }

  async function logout() {
    try {
      await api("auth/logout", { method: "POST", body: "{}" });
    } finally {
      router.replace("/");
    }
  }

  async function archiveSelectedProperty() {
    if (!selected) return;
    const archivedName = selected.name;
    await api(`properties/${selected.id}`, { method: "DELETE" });
    setView("overview");
    setSelectedDeviceId(null);
    setSelectedAlertId(null);
    setShowPropertyForm(false);
    window.history.replaceState({}, "", "/dashboard");
    window.scrollTo({ top: 0, behavior: "auto" });
    await load();
    setSuccessNotice(`${archivedName} foi arquivada. O histórico foi preservado.`);
  }

  async function savePropertySettings(patch: PropertyPatch) {
    if (!selectedId) throw new Error("Selecione uma propriedade para editar.");
    const updated = await api<Property>(`properties/${selectedId}`, {
      method: "PATCH",
      body: JSON.stringify(patch),
    });
    setProperties((current) =>
      current.map((property) => (property.id === updated.id ? updated : property)),
    );
    return updated;
  }

  function navigateView(
    destination: "overview" | "meters" | "alerts" | "settings" | "training" | "telemetry",
  ) {
    setView(destination);
    setSuccessNotice("");
    setError("");
    setSelectedDeviceId(null);
    setSelectedAlertId(null);
    setEditingDeviceId("");
    window.scrollTo({ top: 0, behavior: "instant" });
    window.history.pushState(
      {},
      "",
      destination === "overview" ? "/dashboard" : `/dashboard?view=${destination}`,
    );
  }

  function openMeter(device: Device) {
    setView("meters");
    setSelectedDeviceId(device.id);
    setEditingDeviceId("");
    window.scrollTo({ top: 0, behavior: "instant" });
    window.history.pushState(
      {},
      "",
      `/dashboard?view=meters&device=${encodeURIComponent(device.id)}`,
    );
  }

  function closeMeter() {
    setSelectedDeviceId(null);
    setEditingDeviceId("");
    window.scrollTo({ top: 0, behavior: "instant" });
    window.history.pushState({}, "", "/dashboard?view=meters");
  }

  function openAlert(alert: Alert) {
    setView("alerts");
    setSelectedAlertId(alert.id);
    window.scrollTo({ top: 0, behavior: "instant" });
    window.history.pushState(
      {},
      "",
      `/dashboard?view=alerts&alert=${encodeURIComponent(alert.id)}`,
    );
  }

  function closeAlert() {
    setSelectedAlertId(null);
    window.scrollTo({ top: 0, behavior: "instant" });
    window.history.pushState({}, "", "/dashboard?view=alerts");
  }

  function changePeriod(days: 1 | 7 | 30 | 90) {
    setConsumptionFailed(false);
    setHourlyConsumption(null);
    setHourlyWindowEnd(null);
    setHourlyConsumptionError("");
    setPeriodDays(days);
  }

  function selectProperty(id: string) {
    if (id === selectedId) return;

    setSuccessNotice("");
    setError("");
    setConsumptionFailed(false);
    setConsumption(null);
    setDashboardRefresh(null);
    setHourlyConsumption(null);
    setHourlyWindowEnd(null);
    setHourlyConsumptionError("");
    setAlerts([]);
    setAlertNotice("");
    setSelectedAlertId(null);
    if (view === "alerts" || selectedDeviceId)
      window.history.replaceState({}, "", `/dashboard?view=${view}`);
    setSelectedDeviceId(null);
    setSelectedId(id);
  }

  const chartData = (consumption?.items ?? []).map((item) => ({
    ...item,
    day: new Intl.DateTimeFormat("pt-BR", {
      ...(loadedPeriod === 1
        ? { hour: "2-digit" as const, minute: "2-digit" as const }
        : { day: "2-digit" as const, month: "short" as const }),
      timeZone: selected?.timezone,
    }).format(new Date(item.bucket_start)),
  }));
  const chartTotal = chartData.reduce((sum, point) => sum + point.volume_liters, 0);
  const chartFlagged = chartData.reduce((sum, point) => sum + (point.ml_flagged_liters ?? 0), 0);
  const meterLatestReading = selectedDeviceId
    ? ((readingsDeviceId === selectedDeviceId ? deviceReadings[0] : undefined) ??
      deviceHealth[selectedDeviceId]?.latest_reading)
    : undefined;
  const meterCurrentFlow =
    meterLatestReading?.quality === "valid" ? meterLatestReading.flow_rate_liters_minute : null;
  const meterFlowChartData = useMemo(
    () =>
      [...deviceReadings]
        .reverse()
        .filter(
          (reading) => reading.quality === "valid" && reading.flow_rate_liters_minute !== null,
        )
        .map((reading) => ({
          time: new Intl.DateTimeFormat("pt-BR", {
            hour: "2-digit",
            minute: "2-digit",
            timeZone: selected?.timezone,
          }).format(new Date(reading.recorded_at)),
          flow: reading.flow_rate_liters_minute,
        })),
    [deviceReadings, selected?.timezone],
  );
  const hourlyChartData = useMemo(() => {
    if (hourlyWindowEnd === null) return [];
    const hourMs = 60 * 60 * 1000;
    const end = hourlyWindowEnd;
    const firstHour = end - detailHours * hourMs;
    const bucketByHour = new Map(
      (hourlyConsumption?.items ?? []).map((item) => [new Date(item.bucket_start).getTime(), item]),
    );
    const hourLabel = new Intl.DateTimeFormat("pt-BR", {
      hour: "2-digit",
      timeZone: selected?.timezone ?? "UTC",
      hourCycle: "h23",
    });
    const dateLabel = new Intl.DateTimeFormat("pt-BR", {
      day: "2-digit",
      month: "2-digit",
      timeZone: selected?.timezone ?? "UTC",
    });
    const points = Array.from({ length: detailHours }, (_, index) => {
      const timestamp = firstHour + index * hourMs;
      return {
        hour:
          detailHours === 24
            ? hourLabel.format(timestamp)
            : `${dateLabel.format(timestamp)} ${hourLabel.format(timestamp)}h`,
        periodHour: Number(hourLabel.format(timestamp)),
        volume_liters: bucketByHour.get(timestamp)?.volume_liters ?? null,
        ml_flagged_liters: bucketByHour.get(timestamp)?.ml_flagged_liters ?? 0,
      };
    });
    return detailHours === 24 ? orderHoursFromMidnight(points) : points;
  }, [hourlyConsumption, hourlyWindowEnd, selected?.timezone, detailHours]);
  const cancelPropertyCreation = () => {
    setShowPropertyForm(false);
    setNewProperty("");
    setPropertyCreationError("");
  };
  const propertyCreationForm = (
    <form onSubmit={createProperty} className="inline-form">
      {propertyCreationError && (
        <p role="alert" className="form-notice form-notice--error property-create-error">
          {propertyCreationError}
        </p>
      )}
      <label className="field">
        Nome da propriedade
        <input
          value={newProperty}
          onChange={(event) => {
            setNewProperty(event.target.value);
            setPropertyCreationError("");
          }}
          placeholder="Ex.: Minha casa"
          maxLength={120}
          required
        />
      </label>
      <div className="property-create-actions">
        <button
          className="button button--primary"
          disabled={creatingProperty || !newProperty.trim()}
        >
          {creatingProperty ? "Criando propriedade…" : "Criar propriedade"}
          {!creatingProperty && <span aria-hidden="true">→</span>}
        </button>
        {showPropertyForm && (
          <button
            type="button"
            className="button button--quiet"
            disabled={creatingProperty}
            onClick={cancelPropertyCreation}
          >
            Cancelar
          </button>
        )}
      </div>
    </form>
  );

  const propertyPicker =
    properties.length > 0 ? (
      <PropertyPicker properties={properties} selectedId={selectedId} onChange={selectProperty} />
    ) : null;

  const updatedAt =
    view === "overview"
      ? dashboardRefresh?.checked_at
      : view === "meters" &&
          selectedDevices.length > 0 &&
          selectedDevices.every((device) => deviceHealth[device.id])
        ? meterListUpdatedAt
        : view === "alerts" && alertListUpdate?.propertyId === selectedId
          ? alertListUpdate.at
          : undefined;

  return (
    <main className="dashboard-page">
      <div className="dashboard-shell">
        <aside className="app-sidebar" aria-label="Menu da aplicação">
          <div className="sidebar-brand">
            <Brand lightArtwork="/design/aquaflow-logo-dashboard.png" />
          </div>
          {propertyPicker}
          <nav className="app-nav" aria-label="Navegação principal">
            {(
              [
                ["overview", "Visão geral"],
                ["meters", "Medidores"],
                ["alerts", "Alertas"],
                ["settings", "Configurações"],
              ] as const
            ).map(([destination, label]) => (
              <button
                key={destination}
                type="button"
                aria-current={view === destination ? "page" : undefined}
                className={`nav-link${view === destination ? " nav-link--active" : ""}`}
                onClick={() => navigateView(destination)}
              >
                <span className="nav-link-label">{label}</span>
              </button>
            ))}
            <span className="sidebar-section-label nav-section-label">Área técnica</span>
            <button
              type="button"
              aria-current={view === "training" ? "page" : undefined}
              className={`nav-link${view === "training" ? " nav-link--active" : ""}`}
              onClick={() => navigateView("training")}
            >
              <span className="nav-link-label">Modelos e treinamento</span>
            </button>
            <button
              type="button"
              aria-current={view === "telemetry" ? "page" : undefined}
              className={view === "telemetry" ? "nav-link nav-link--active" : "nav-link"}
              onClick={() => navigateView("telemetry")}
            >
              Telemetria e inferências
            </button>
          </nav>
          <div className="sidebar-footer">
            <button onClick={logout} className="button button--quiet">
              Sair da conta
            </button>
          </div>
        </aside>
        <div className="dashboard-main">
          <header className="app-header">
            <div className="app-header-inner">
              <div className="app-header-context">
                <div className="mobile-header-brand">
                  <Brand compact />
                </div>
                <span className="app-context-property">
                  {view === "telemetry"
                    ? "Área técnica / Monitoramento"
                    : view === "training"
                      ? "Área técnica / Machine Learning"
                      : (selected?.name ?? "Acompanhamento da sua água")}
                </span>
              </div>
              <div className="header-actions">
                {updatedAt && (
                  <span className="health-updated">{formatRelativeUpdate(updatedAt)}</span>
                )}
                <ThemeToggle />
                <button onClick={logout} className="button button--quiet mobile-logout">
                  Sair
                </button>
              </div>
            </div>
          </header>
          <div className="dashboard-content" id="overview">
            <section
              className={`dashboard-heading${(view === "meters" && !selectedDeviceId) || (view === "alerts" && !selectedAlertId) ? " dashboard-heading--device-list" : ""}`}
            >
              <div>
                <h1 id={view === "meters" && selectedDeviceId ? "meter-detail-title" : undefined}>
                  {view === "telemetry"
                    ? "Telemetria e inferências"
                    : view === "meters"
                      ? (selectedDevice?.name ?? "Seus medidores")
                      : view === "alerts"
                        ? selectedAlert
                          ? alertTitle(selectedAlert.detector_type)
                          : "O que merece atenção"
                        : view === "settings"
                          ? showPropertyForm
                            ? "Adicionar propriedade"
                            : !selected
                              ? "Vamos começar pela sua casa"
                              : "Sua casa, do seu jeito"
                          : view === "training"
                            ? "Modelos e treinamento"
                            : "Sua água, de perto"}
                </h1>
                <p>
                  {view === "telemetry"
                    ? "Veja se o medidor está enviando dados, quanta água está passando e o que a análise automática achou."
                    : view === "meters"
                      ? selectedDevice
                        ? `${selected?.name ?? "Sua casa"} · ${selectedDevice.serial_number}`
                        : "Veja onde a água está sendo acompanhada."
                      : view === "alerts"
                        ? selectedAlert
                          ? `${selectedAlertDevice} · ${formatDate(selectedAlert.detected_at)}`
                          : "Entenda os avisos e acompanhe cada situação."
                        : view === "settings"
                          ? showPropertyForm
                            ? "Organize o acompanhamento de outro local."
                            : !selected
                              ? "Crie um local para organizar seus medidores."
                              : "Ajuste os dados e o acompanhamento da sua casa."
                          : view === "training"
                            ? "Acompanhe as avaliações, compare modelos e consulte cada treinamento."
                            : "Acompanhe o consumo e o que merece atenção."}
                </p>
              </div>
              <div className="mobile-property-picker">{propertyPicker}</div>
              {view === "meters" && selectedDevice && (
                <div className="meter-detail-actions meter-detail-actions--top">
                  <button
                    type="button"
                    className="button button--outline meter-edit-trigger"
                    onClick={() => {
                      beginDeviceEdit(selectedDevice);
                      requestAnimationFrame(() =>
                        document.getElementById("meter-edit-name")?.focus(),
                      );
                    }}
                  >
                    Editar medidor
                  </button>
                  <button
                    type="button"
                    className="button button--quiet meter-retire-trigger"
                    onClick={() => retireDialog.current?.showModal()}
                  >
                    Retirar medidor
                  </button>
                </div>
              )}
              {view === "meters" && selected && !selectedDeviceId && (
                <button
                  className="button button--primary add-meter-button add-meter-button--desktop"
                  onClick={() => {
                    setShowDeviceForm(true);
                    requestAnimationFrame(() =>
                      document
                        .getElementById("new-meter-form")
                        ?.scrollIntoView({ block: "center" }),
                    );
                  }}
                >
                  Adicionar medidor
                </button>
              )}
            </section>
            {error && !(properties.length === 0 && !loading) && (
              <div role="alert" className="notice notice--error dashboard-notice">
                <span>{error}</span>
                <button
                  type="button"
                  className="button button--quiet dashboard-notice-retry"
                  onClick={() => void load(selectedId || undefined)}
                >
                  Tentar novamente
                </button>
              </div>
            )}
            {successNotice && (
              <p role="status" className="form-notice form-notice--success dashboard-success">
                {successNotice}
              </p>
            )}
            {view === "training" ? (
              <MLTrainingView canTrain={isAdmin} />
            ) : view === "telemetry" ? (
              <TelemetryView
                key={selectedId}
                devices={selectedDevices}
                propertyId={selectedId}
                timezone={selected?.timezone ?? "UTC"}
                load={api}
              />
            ) : loading && properties.length === 0 ? (
              <LoadingCard />
            ) : error && properties.length === 0 ? (
              <section className="surface load-error-card" aria-labelledby="load-error-title">
                <span className="eyebrow">Não foi possível carregar</span>
                <h2 id="load-error-title">Sua casa não apareceu desta vez</h2>
                <p>Confira sua conexão e tente carregar as informações novamente.</p>
                <button
                  type="button"
                  className="button button--primary"
                  onClick={() => void load()}
                >
                  Tentar novamente
                </button>
              </section>
            ) : properties.length === 0 ? (
              <section
                className="surface first-property-card"
                aria-labelledby="first-property-title"
              >
                <div>
                  <span className="eyebrow">Vamos começar</span>
                  <h2 id="first-property-title">Como você chama este lugar?</h2>
                  <p>Depois, você poderá conectar os medidores e acompanhar as leituras.</p>
                </div>
                {propertyCreationForm}
              </section>
            ) : (
              <>
                {view === "settings" && showPropertyForm && (
                  <section
                    className="surface property-create-page"
                    aria-labelledby="property-create-title"
                  >
                    <button
                      type="button"
                      className="button button--quiet property-create-back"
                      onClick={cancelPropertyCreation}
                    >
                      <span aria-hidden="true">←</span> Configurações
                    </button>
                    <div className="property-create-intro">
                      <span className="eyebrow">Novo local</span>
                      <h2 id="property-create-title">Como você chama este lugar?</h2>
                      <p>Depois, você poderá cadastrar medidores e ajustar as configurações.</p>
                    </div>
                    {propertyCreationForm}
                  </section>
                )}
                {view === "settings" && !showPropertyForm && selected && (
                  <PropertySettingsForm
                    key={selected.id}
                    property={selected}
                    onSave={savePropertySettings}
                    onArchive={archiveSelectedProperty}
                  />
                )}
                {view === "settings" && !showPropertyForm && (
                  <section
                    className="surface settings-card property-create-card"
                    aria-labelledby="new-property-title"
                  >
                    <div className="section-heading property-create-heading">
                      <div>
                        <h2 id="new-property-title">Propriedades</h2>
                        <p className="section-subtitle">
                          Cadastre outro local para acompanhar seus medidores.
                        </p>
                      </div>
                      {!showPropertyForm && (
                        <button
                          type="button"
                          className="button button--primary"
                          onClick={() => {
                            setNewProperty("");
                            setPropertyCreationError("");
                            setShowPropertyForm(true);
                            window.scrollTo({ top: 0, behavior: "auto" });
                          }}
                        >
                          Adicionar propriedade <span aria-hidden="true">→</span>
                        </button>
                      )}
                    </div>
                  </section>
                )}
                {view === "overview" && selectedDevices.length === 0 ? (
                  <section className="surface empty-overview-card">
                    <div>
                      <span className="eyebrow">Seu acompanhamento</span>
                      <h2>Sua casa está pronta para começar</h2>
                      <p>Adicione um medidor para acompanhar o consumo por aqui.</p>
                    </div>
                    <button
                      type="button"
                      className="button button--primary"
                      onClick={() => {
                        setShowDeviceForm(true);
                        navigateView("meters");
                      }}
                    >
                      Adicionar medidor <span aria-hidden="true">→</span>
                    </button>
                    <small>Ainda faltam leituras para mostrar o consumo deste período.</small>
                  </section>
                ) : view === "overview" ? (
                  <section className="metrics-grid" aria-label="Resumo de consumo">
                    <Metric
                      featured
                      label={`Seu consumo · ${consumptionWindowLabel((consumption ? loadedPeriod : periodDays) * 24)}`}
                      value={
                        consumption?.summary.valid_interval_count
                          ? consumption.summary.total_volume_liters.toLocaleString("pt-BR", {
                              maximumFractionDigits: 1,
                            })
                          : "—"
                      }
                      unit={consumption?.summary.valid_interval_count ? "litros" : undefined}
                      note={
                        consumption?.summary.valid_interval_count
                          ? comparison
                          : consumption
                            ? "Ainda faltam leituras para calcular o consumo"
                            : "Buscando o consumo…"
                      }
                    />
                    <Metric
                      label="Medidores"
                      value={`${metersWithReadings}`}
                      unit="com leituras recebidas"
                    />
                    <Metric
                      label="Para acompanhar"
                      value={`${activeAlertCount}`}
                      unit={activeAlertCount === 1 ? "aviso" : "avisos"}
                      attention={activeAlertCount > 0}
                      actionLabel={firstActiveAlert ? "Ver alertas" : undefined}
                      onAction={firstActiveAlert ? () => navigateView("alerts") : undefined}
                    />
                  </section>
                ) : null}
                {view === "meters" &&
                  selectedDeviceId &&
                  (selectedDevice ? (
                    <section className="meter-detail-page" aria-labelledby="meter-detail-title">
                      <button
                        type="button"
                        className="button button--quiet meter-detail-back"
                        onClick={closeMeter}
                      >
                        <span aria-hidden="true">←</span> Seus medidores
                      </button>
                      {deviceNotice?.createdDeviceId === selectedDevice.id && (
                        <p className="meter-created-label" role="status">
                          <span aria-hidden="true">✓</span> {deviceNotice.message}
                        </p>
                      )}
                      {provisioned?.deviceId === selectedDevice.id && (
                        <section className="surface settings-card meter-credential">
                          <h2>Chave do medidor</h2>
                          <p className="section-subtitle">
                            Copie a chave para configurar o medidor. Ela fica disponível até você
                            recarregar a página ou cadastrar outro medidor.
                          </p>
                          <div className="meter-credential-value">
                            <code>{provisioned.key}</code>
                            <button
                              type="button"
                              onClick={() => void copyDeviceKey()}
                              className="button button--primary"
                            >
                              Copiar chave
                            </button>
                          </div>
                          <span role="status">
                            {keyCopyStatus === "copied" && "Chave copiada."}
                            {keyCopyStatus === "error" &&
                              "Não foi possível copiar automaticamente. Selecione e copie a chave exibida."}
                          </span>
                        </section>
                      )}
                      {deviceNotice?.kind === "success" && !deviceNotice.createdDeviceId && (
                        <p role="status" className="meter-created-label">
                          {deviceNotice.message}
                        </p>
                      )}
                      {editingDeviceId === selectedDevice.id && (
                        <section
                          className="surface settings-card"
                          aria-labelledby="meter-edit-title"
                        >
                          <h2 id="meter-edit-title">Editar medidor</h2>
                          <form
                            className="meter-edit-settings"
                            onSubmit={(event) => void saveDevice(event, selectedDevice)}
                          >
                            <div className="settings-grid">
                              <label className="field">
                                Nome do medidor
                                <input
                                  id="meter-edit-name"
                                  value={editingDeviceName}
                                  onChange={(event) => setEditingDeviceName(event.target.value)}
                                  required
                                  maxLength={120}
                                />
                              </label>
                              <label className="field">
                                Intervalo de leitura (segundos)
                                <input
                                  type="number"
                                  min={5}
                                  max={86400}
                                  step={1}
                                  value={editingDeviceInterval}
                                  onChange={(event) => setEditingDeviceInterval(event.target.value)}
                                  required
                                />
                              </label>
                            </div>
                            <label className="field">
                              Descrição (opcional)
                              <input
                                value={editingDeviceDescription}
                                maxLength={240}
                                onChange={(event) =>
                                  setEditingDeviceDescription(event.target.value)
                                }
                                placeholder="Ex.: Entrada de água da casa"
                              />
                            </label>
                            {deviceNotice?.kind === "error" && (
                              <p role="alert" className="form-notice form-notice--error">
                                {deviceNotice.message}
                              </p>
                            )}
                            <div className="settings-actions">
                              <button
                                type="button"
                                className="button button--quiet"
                                disabled={deviceActionId === selectedDevice.id}
                                onClick={() => {
                                  setEditingDeviceId("");
                                  setDeviceNotice(null);
                                  requestAnimationFrame(() =>
                                    document
                                      .querySelector<HTMLButtonElement>(".meter-edit-trigger")
                                      ?.focus(),
                                  );
                                }}
                              >
                                Cancelar
                              </button>
                              <button
                                type="submit"
                                className="button button--primary"
                                disabled={deviceActionId === selectedDevice.id}
                              >
                                {deviceActionId === selectedDevice.id
                                  ? "Salvando…"
                                  : "Salvar alterações"}
                              </button>
                            </div>
                          </form>
                        </section>
                      )}
                      <section className="meter-current-card" aria-label="Última leitura">
                        <span className="eyebrow">
                          {meterLatestReading
                            ? `Última leitura · ${formatDate(meterLatestReading.recorded_at)}`
                            : "Aguardando a primeira leitura"}
                        </span>
                        <strong className="meter-current-value">
                          {meterCurrentFlow == null
                            ? "—"
                            : `${Number(meterCurrentFlow).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} L/min`}
                        </strong>
                        <span>
                          {deviceReadingsError
                            ? "Não foi possível atualizar a conexão"
                            : deviceReadingsLoading
                              ? "Consultando conexão…"
                              : meterLatestReading
                                ? Date.now() - Date.parse(meterLatestReading.received_at) <=
                                  selectedDevice.expected_interval_seconds * 2_000
                                  ? "Recebendo leituras"
                                  : "Sem comunicação recente"
                                : "Ainda sem leituras"}
                        </span>
                      </section>
                      <section className="surface chart-card meter-history-card">
                        <div>
                          <h2>Vazão recente</h2>
                          <p className="section-subtitle">Litros por minuto</p>
                        </div>
                        {deviceReadingsError ? (
                          <p role="alert" className="notice notice--error">
                            {deviceReadingsError}
                          </p>
                        ) : deviceReadingsLoading ? (
                          <p role="status" className="meter-history-empty">
                            Carregando as leituras do medidor…
                          </p>
                        ) : meterFlowChartData.length ? (
                          <div
                            className="chart-wrap meter-detail-chart"
                            role="img"
                            aria-label="Vazão nas últimas leituras recebidas do medidor"
                          >
                            <p className="sr-only">
                              {[...deviceReadings]
                                .filter(
                                  (reading) =>
                                    reading.quality === "valid" &&
                                    reading.flow_rate_liters_minute !== null,
                                )
                                .slice(0, 20)
                                .map(
                                  (reading) =>
                                    `${formatDate(reading.recorded_at)}: ${Number(reading.flow_rate_liters_minute).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} litros por minuto`,
                                )
                                .join(". ")}
                            </p>
                            <ResponsiveContainer width="100%" height="100%">
                              <AreaChart
                                data={meterFlowChartData}
                                margin={{ top: 14, right: 12, left: -18, bottom: 0 }}
                              >
                                <CartesianGrid vertical={false} stroke="var(--chart-grid)" />
                                <XAxis
                                  dataKey="time"
                                  axisLine={false}
                                  tickLine={false}
                                  tick={{ fill: "var(--muted)", fontSize: 12 }}
                                  minTickGap={30}
                                />
                                <YAxis
                                  axisLine={false}
                                  tickLine={false}
                                  tick={{ fill: "var(--muted)", fontSize: 12 }}
                                />
                                <Tooltip
                                  formatter={(value) => [
                                    `${Number(value).toLocaleString("pt-BR")} L/min`,
                                    "Vazão",
                                  ]}
                                  contentStyle={{
                                    borderRadius: 14,
                                    borderColor: "var(--line)",
                                    background: "var(--surface)",
                                    color: "var(--ink)",
                                  }}
                                />
                                <Area
                                  type="monotone"
                                  dataKey="flow"
                                  stroke="var(--accent)"
                                  strokeWidth={3}
                                  fill="none"
                                  activeDot={{
                                    r: 5,
                                    fill: "var(--accent-strong)",
                                    stroke: "var(--surface)",
                                    strokeWidth: 2,
                                  }}
                                />
                              </AreaChart>
                            </ResponsiveContainer>
                          </div>
                        ) : (
                          <p className="meter-history-empty">
                            Ainda não há leituras suficientes para mostrar o histórico.
                          </p>
                        )}
                      </section>
                      <ResidentMeterAnalysis
                        key={selectedDevice.id}
                        deviceId={selectedDevice.id}
                        timezone={selected?.timezone ?? "America/Sao_Paulo"}
                        load={api}
                        openAlert={async (alertId) => {
                          const result = await api<{ items: Alert[] }>(
                            `properties/${selectedDevice.property_id}/alerts?alert_id=${encodeURIComponent(alertId)}&limit=1`,
                          );
                          const alert = result.items[0];
                          if (!alert) throw new Error("Aviso indisponível.");
                          setAlerts((current) => [
                            alert,
                            ...current.filter((item) => item.id !== alert.id),
                          ]);
                          openAlert(alert);
                        }}
                      />
                      <dialog
                        ref={retireDialog}
                        className="property-archive-dialog"
                        aria-labelledby="meter-retire-title"
                        aria-describedby="meter-retire-description"
                        onCancel={(event) => {
                          if (deviceActionId === selectedDevice.id) event.preventDefault();
                        }}
                      >
                        <h2 id="meter-retire-title">Retirar medidor?</h2>
                        <p id="meter-retire-description">
                          <strong>{selectedDevice.name}</strong> deixará de aparecer na lista. O
                          histórico de leituras será preservado.
                        </p>
                        <div className="property-archive-dialog-actions">
                          <button
                            type="button"
                            className="button button--quiet"
                            autoFocus
                            disabled={deviceActionId === selectedDevice.id}
                            onClick={() => retireDialog.current?.close()}
                          >
                            Cancelar
                          </button>
                          <button
                            type="button"
                            className="button property-archive-confirm"
                            disabled={deviceActionId === selectedDevice.id}
                            onClick={async (event) => {
                              const dialog = event.currentTarget.closest("dialog");
                              await retireDevice(selectedDevice);
                              dialog?.close();
                            }}
                          >
                            {deviceActionId === selectedDevice.id
                              ? "Retirando…"
                              : "Confirmar retirada"}
                          </button>
                        </div>
                      </dialog>
                    </section>
                  ) : loading ? (
                    <LoadingCard />
                  ) : (
                    <section className="surface alert-not-found">
                      <p>Este medidor não está disponível nesta propriedade.</p>
                      <button className="button button--quiet" onClick={closeMeter}>
                        Voltar aos medidores
                      </button>
                    </section>
                  ))}
                {view !== "alerts" &&
                  view !== "settings" &&
                  !selectedDeviceId &&
                  !(view === "overview" && selectedDevices.length === 0) && (
                    <section
                      className={`dashboard-grid${view !== "overview" ? " dashboard-grid--single" : ""}`}
                    >
                      {view === "overview" && (
                        <article className="surface chart-card">
                          <div className="section-heading">
                            <div>
                              <h2>
                                {periodDays === 1
                                  ? "Consumo ao longo das horas"
                                  : "Consumo ao longo dos dias"}
                              </h2>
                            </div>
                            <fieldset className="consumption-period">
                              <legend className="sr-only">Período do gráfico</legend>
                              {([1, 7, 30, 90] as const).map((days) => (
                                <label key={days}>
                                  <input
                                    className="sr-only"
                                    type="radio"
                                    name="consumption-period"
                                    checked={periodDays === days}
                                    onChange={() => changePeriod(days)}
                                  />
                                  <span>{days === 1 ? "24 h" : `${days} dias`}</span>
                                </label>
                              ))}
                            </fieldset>
                          </div>
                          <p className="section-subtitle">
                            {periodDays === 1 ? "Litros por hora" : "Litros por dia"}
                          </p>
                          <div
                            className={`chart-wrap consumption-chart${consumptionPending ? " consumption-chart--pending" : ""}`}
                            aria-busy={consumptionPending}
                            role="img"
                            aria-label={`Gráfico do consumo diário nos últimos ${consumption ? loadedPeriod : periodDays} dias`}
                          >
                            {consumptionPending && (
                              <div className="consumption-chart-progress" aria-hidden="true" />
                            )}
                            <p className="sr-only">
                              {chartData.length
                                ? chartData
                                    .map(
                                      (point) =>
                                        `${point.day}: ${point.volume_liters} litros, ${point.ml_flagged_liters ?? 0} com aviso da análise`,
                                    )
                                    .join(". ")
                                : !consumption && !error
                                  ? "Carregando consumo."
                                  : "Ainda não há leituras suficientes para exibir o gráfico."}
                            </p>
                            {chartData.length ? (
                              <ResponsiveContainer
                                key={loadedPeriod}
                                className="consumption-chart-enter"
                                width="100%"
                                height="100%"
                              >
                                <AreaChart
                                  data={chartData}
                                  margin={{ top: 12, right: 8, left: -18, bottom: 0 }}
                                >
                                  <defs>
                                    <linearGradient id="total-consumption-fill" x1="0" y1="0" x2="0" y2="1">
                                      <stop offset="0%" stopColor="var(--accent)" stopOpacity={0.26} />
                                      <stop offset="100%" stopColor="var(--accent)" stopOpacity={0.10} />
                                    </linearGradient>
                                  </defs>
                                  <CartesianGrid vertical={false} stroke="var(--chart-grid)" />
                                  <XAxis
                                    dataKey="day"
                                    axisLine={false}
                                    tickLine={false}
                                    tick={{ fill: "var(--muted)", fontSize: 12 }}
                                    dy={10}
                                  />
                                  <YAxis
                                    axisLine={false}
                                    tickLine={false}
                                    tick={{ fill: "var(--muted)", fontSize: 12 }}
                                  />
                                  <Tooltip
                                    formatter={(value, name) => [
                                      `${Number(value).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} L`,
                                      name,
                                    ]}
                                    contentStyle={{
                                      borderRadius: 14,
                                      borderColor: "var(--line)",
                                      background: "var(--surface)",
                                      color: "var(--ink)",
                                    }}
                                  />
                                  <Area
                                    type="linear"
                                    isAnimationActive={false}
                                    dataKey="volume_liters"
                                    name="Consumo total"
                                    stroke="var(--accent)"
                                    strokeWidth={3}
                                    fill="url(#total-consumption-fill)"
                                    fillOpacity={1}
                                    activeDot={{
                                      r: 5,
                                      fill: "var(--accent-strong)",
                                      stroke: "var(--surface)",
                                      strokeWidth: 2,
                                    }}
                                  />
                                  <Area
                                    type="linear"
                                    isAnimationActive={false}
                                    dataKey="ml_flagged_liters"
                                    name="Com aviso da análise"
                                    stroke="var(--warm)"
                                    strokeWidth={2}
                                    strokeDasharray="5 4"
                                    fill="var(--warm)"
                                    fillOpacity={0.22}
                                  />
                                </AreaChart>
                              </ResponsiveContainer>
                            ) : (
                              <div className="empty-chart">
                                {consumptionPending ? (
                                  <span className="sr-only">Carregando consumo…</span>
                                ) : (
                                  <>
                                    <span className="empty-chart-icon" aria-hidden="true">
                                      ≈
                                    </span>
                                    <p>Aguardando as primeiras leituras</p>
                                    <span>
                                      Assim que o medidor enviar leituras suficientes, o consumo
                                      aparecerá aqui.
                                    </span>
                                  </>
                                )}
                              </div>
                            )}
                          </div>
                          {chartData.length > 0 && (
                            <ConsumptionLegend total={chartTotal} flagged={chartFlagged} />
                          )}
                          <details className="overview-insights">
                            <summary className="overview-insights-toggle">
                              Detalhes do consumo
                            </summary>
                            <div className="overview-insights-content">
                              <OverviewInsights
                                hours={detailHours}
                                hourlyData={hourlyChartData}
                                hourlyLoading={!hourlyConsumption && !hourlyConsumptionError}
                                hourlyError={hourlyConsumptionError}
                              />
                            </div>
                          </details>
                        </article>
                      )}
                      {view === "overview" && selectedId && (
                        <ConsumptionClassificationCard
                          key={`${selectedId}:${periodDays}`}
                          propertyId={selectedId}
                          days={periodDays}
                          request={api}
                        />
                      )}
                      {view === "overview" && selectedId && (
                        <WaterCostCard key={selectedId} propertyId={selectedId} request={api} />
                      )}
                      {view === "meters" && (
                        <article
                          className="surface meters-card"
                          id="meters"
                          aria-label={`Medidores de ${selected?.name ?? "esta propriedade"}`}
                        >
                          {deviceNotice &&
                            !deviceNotice.createdDeviceId &&
                            !(showDeviceForm && deviceNotice.kind === "error") && (
                              <p
                                role={deviceNotice.kind === "error" ? "alert" : "status"}
                                className={`form-notice form-notice--${deviceNotice.kind} meter-list-notice`}
                              >
                                {deviceNotice.message}
                              </p>
                            )}
                          {selectedDevices.length ? (
                            <ul className="meter-list">
                              {selectedDevices.map((device) => {
                                const health = deviceHealth[device.id];
                                const lastSeen = health?.last_seen_at ?? device.last_seen_at;
                                const connected = health
                                  ? health.connectivity === "online"
                                  : lastSeen !== null &&
                                    Date.now() - new Date(lastSeen).getTime() <=
                                      device.expected_interval_seconds * 2 * 1000;
                                const neverConnected =
                                  health?.connectivity === "never_connected" ||
                                  (!health && lastSeen === null);
                                const reading = health?.latest_reading;
                                const readingValue =
                                  reading?.quality === "valid" &&
                                  reading.flow_rate_liters_minute !== null
                                    ? `${Number(reading.flow_rate_liters_minute).toLocaleString("pt-BR", { maximumFractionDigits: 3 })} L/min`
                                    : reading?.cumulative_volume_liters !== null &&
                                        reading?.cumulative_volume_liters !== undefined
                                      ? `${Number(reading.cumulative_volume_liters).toLocaleString("pt-BR", { maximumFractionDigits: 3 })} L acumulados`
                                      : null;
                                return (
                                  <li key={device.id} className="meter-row">
                                    <div className="meter-card-identity">
                                      <strong className="meter-list-name">{device.name}</strong>
                                      {device.description && <p>{device.description}</p>}
                                    </div>
                                    <small
                                      className="meter-list-reading"
                                      title={
                                        reading
                                          ? formatDate(reading.recorded_at)
                                          : lastSeen
                                            ? formatDate(lastSeen)
                                            : undefined
                                      }
                                    >
                                      {reading
                                        ? `Última leitura${readingValue ? ` · ${readingValue}` : ""} · ${formatRelativeUpdate(reading.recorded_at).replace("Atualizado", "").trim()}`
                                        : lastSeen
                                          ? `Último contato ${formatRelativeUpdate(lastSeen).replace("Atualizado", "").trim()}`
                                          : "Aguardando a primeira leitura"}
                                    </small>
                                    <span
                                      className={`meter-status ${!connected && !neverConnected ? "meter-status--offline" : "meter-status--online"}`}
                                    >
                                      {connected
                                        ? "Recebendo leituras"
                                        : neverConnected
                                          ? "Ainda sem leituras"
                                          : "Sem comunicação"}
                                    </span>
                                    <button
                                      type="button"
                                      className="button button--quiet alert-view-button meter-open-button"
                                      aria-label={`Ver detalhes de ${device.name}`}
                                      onClick={() => openMeter(device)}
                                    >
                                      Ver detalhes
                                    </button>
                                  </li>
                                );
                              })}
                            </ul>
                          ) : (
                            <div className="empty-meter">
                              <strong>Ainda não há medidores nesta casa</strong>
                              <span>
                                Adicione um medidor para começar a acompanhar as leituras.
                              </span>
                            </div>
                          )}
                          {!showDeviceForm && (
                            <button
                              type="button"
                              className="button button--primary add-meter-button add-meter-button--mobile"
                              onClick={() => {
                                setShowDeviceForm(true);
                                requestAnimationFrame(() =>
                                  document
                                    .getElementById("new-meter-form")
                                    ?.scrollIntoView({ block: "center" }),
                                );
                              }}
                            >
                              Adicionar medidor
                            </button>
                          )}
                          <form
                            hidden={!showDeviceForm}
                            id="new-meter-form"
                            onSubmit={createDevice}
                            className="surface settings-card meter-create-form"
                            aria-labelledby="new-meter-title"
                          >
                            <h2 id="new-meter-title">Adicionar medidor</h2>
                            <p className="section-subtitle">
                              Dê um nome ao medidor e informe o número de série do equipamento.
                            </p>
                            <div className="settings-grid">
                              <label className="field">
                                Nome do medidor
                                <input
                                  value={newDevice}
                                  onChange={(event) => setNewDevice(event.target.value)}
                                  placeholder="Ex.: Medidor principal"
                                  required
                                />
                              </label>
                              <label className="field">
                                Número de série
                                <input
                                  value={newSerial}
                                  onChange={(event) => setNewSerial(event.target.value)}
                                  required
                                />
                              </label>
                              <label className="field">
                                Descrição (opcional)
                                <input
                                  value={newDeviceDescription}
                                  maxLength={240}
                                  onChange={(event) => setNewDeviceDescription(event.target.value)}
                                  placeholder="Ex.: Entrada de água da casa"
                                />
                              </label>
                            </div>
                            {deviceNotice?.kind === "error" && (
                              <p role="alert" className="form-notice form-notice--error">
                                {deviceNotice.message}
                              </p>
                            )}
                            <div className="settings-actions">
                              <button
                                type="button"
                                className="button button--quiet"
                                disabled={provisioning}
                                onClick={() => {
                                  setShowDeviceForm(false);
                                  if (deviceNotice?.kind === "error") setDeviceNotice(null);
                                }}
                              >
                                Cancelar
                              </button>
                              <button disabled={provisioning} className="button button--primary">
                                {provisioning ? "Adicionando medidor…" : "Adicionar medidor"}
                              </button>
                            </div>
                          </form>
                          {!showDeviceForm && selectedDevices.length > 0 && (
                            <aside className="list-guidance">
                              <h2>Um medidor sem comunicação?</h2>
                              <p>Confira a alimentação e a conexão do equipamento.</p>
                            </aside>
                          )}
                        </article>
                      )}
                    </section>
                  )}
                {view === "alerts" &&
                  (selectedAlert ? (
                    <AlertDetail
                      alert={selectedAlert}
                      timezone={selected?.timezone}
                      notice={alertNotice}
                      busy={alertActionId === selectedAlert.id}
                      onBack={closeAlert}
                      onAcknowledge={() => void updateAlert(selectedAlert, "acknowledge")}
                      onResolve={() => void updateAlert(selectedAlert, "resolve")}
                      onFalsePositive={() => void updateAlert(selectedAlert, "false-positive")}
                    />
                  ) : alertsLoading ? (
                    <LoadingCard />
                  ) : selectedAlertId ? (
                    <section className="surface alert-not-found">
                      <p>Este aviso não está disponível nesta propriedade.</p>
                      <button className="button button--quiet" onClick={closeAlert}>
                        Voltar aos avisos
                      </button>
                    </section>
                  ) : (
                    <section
                      className="surface alerts-card"
                      id="alerts"
                      aria-label="Avisos da propriedade"
                    >
                      {alertNotice && (
                        <p role="status" className="form-notice form-notice--success">
                          {alertNotice}
                        </p>
                      )}
                      <div className="alert-filters" role="group" aria-label="Filtrar avisos">
                        {(
                          [
                            ["open", `Ativos (${openAlertCount})`],
                            ["acknowledged", "Reconhecidos"],
                            ["resolved", "Resolvidos"],
                            ["all", "Todos"],
                          ] as const
                        ).map(([filter, label]) => (
                          <button
                            key={filter}
                            type="button"
                            className="button button--quiet"
                            aria-pressed={alertFilter === filter}
                            onClick={() => {
                              setAlertFilter(filter);
                              setAlertVisibleLimit(5);
                            }}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                      {visibleAlerts.length || alertsHasMore ? (
                        <>
                          <ul className="alert-list" id="alerts-list">
                            {visibleAlerts.slice(0, alertVisibleLimit).map((alert) => {
                              const deviceName =
                                alert.device_name ??
                                devices.find((device) => device.id === alert.device_id)?.name ??
                                "Medidor não identificado";
                              const statusLabel =
                                alert.status === "acknowledged"
                                  ? "Reconhecido"
                                  : alert.status === "resolved"
                                    ? "Resolvido"
                                    : alert.status === "false_positive"
                                      ? "Marcado como falso positivo"
                                      : null;
                              const story = alertStory(alert, selected?.timezone);
                              return (
                                <li className="alert-row" key={alert.id}>
                                  <div className="alert-main">
                                    <div className="alert-title-line">
                                      <strong>{alertTitle(alert.detector_type)}</strong>
                                      {statusLabel && (
                                        <span
                                          className={`alert-status alert-status--${alert.status}`}
                                        >
                                          {statusLabel}
                                        </span>
                                      )}
                                    </div>
                                    <p>{story.description}</p>
                                    <small className="alert-observed-period">{story.when}</small>
                                  </div>
                                  <small className="alert-list-meta">{deviceName}</small>
                                  <button
                                    type="button"
                                    className="button button--quiet alert-view-button"
                                    aria-label={`Ver aviso: ${alertTitle(alert.detector_type)}`}
                                    onClick={() => openAlert(alert)}
                                  >
                                    Ver aviso
                                  </button>
                                </li>
                              );
                            })}
                          </ul>
                          {(alertVisibleLimit < visibleAlerts.length || alertsHasMore) && (
                            <button
                              className="button button--outline alert-load-more"
                              aria-controls="alerts-list"
                              disabled={loadingMoreAlerts}
                              onClick={() => void loadMoreAlerts()}
                            >
                              {loadingMoreAlerts ? "Carregando…" : "Carregar mais"}
                            </button>
                          )}
                        </>
                      ) : (
                        <div className="alert-empty">
                          <strong>Nenhum aviso para mostrar</strong>
                          <p>Quando houver algo para acompanhar, ele aparecerá aqui.</p>
                        </div>
                      )}
                      {visibleAlerts.length > 0 && (
                        <aside className="list-guidance">
                          <h2>Os avisos ajudam a acompanhar sua casa</h2>
                          <p>
                            Uma mudança no consumo merece verificação. Ela, sozinha, não confirma um
                            vazamento.
                          </p>
                        </aside>
                      )}
                    </section>
                  ))}
              </>
            )}
          </div>
        </div>
      </div>
    </main>
  );
}

function formatDate(value: string): string {
  return new Intl.DateTimeFormat("pt-BR", {
    dateStyle: "short",
    timeStyle: "short",
  }).format(new Date(value));
}

function formatRelativeUpdate(value: string): string {
  const elapsedSeconds = Math.max(0, Math.floor((Date.now() - new Date(value).getTime()) / 1000));
  if (!Number.isFinite(elapsedSeconds)) return "Atualização indisponível";
  if (elapsedSeconds < 60) return "Atualizado agora";
  if (elapsedSeconds < 3600) {
    const minutes = Math.floor(elapsedSeconds / 60);
    return `Atualizado há ${minutes} ${minutes === 1 ? "minuto" : "minutos"}`;
  }
  if (elapsedSeconds < 86400) {
    const hours = Math.floor(elapsedSeconds / 3600);
    return `Atualizado há ${hours} ${hours === 1 ? "hora" : "horas"}`;
  }
  const days = Math.floor(elapsedSeconds / 86400);
  return `Atualizado há ${days} ${days === 1 ? "dia" : "dias"}`;
}

function alertTitle(detectorType: string): string {
  if (detectorType === "continuous_flow") return "Consumo contínuo";
  if (detectorType === "night_consumption") return "Consumo à noite";
  if (detectorType === "device_offline") return "Medidor sem comunicação";
  if (detectorType === "ml_anomaly") return "Uso de água para conferir";
  return "Aviso de consumo";
}

function alertStory(alert: Alert, timezone?: string) {
  const evidence = alert.evidence;
  const signals = objectEvidence(evidence.latest_signals);
  const number = (key: string, source = evidence) => {
    const value = source[key];
    return typeof value === "number" && Number.isFinite(value) ? value : null;
  };
  const date = (value: string) =>
    new Date(value).toLocaleString("pt-BR", {
      timeZone: timezone,
      dateStyle: "short",
      timeStyle: "short",
    });
  const rate = (value: number) =>
    `${value.toLocaleString("pt-BR", { maximumFractionDigits: 3 })} L/min`;
  const duration = (minutes: number) =>
    minutes < 1 ? `${Math.round(minutes * 60)} s` : formatObservedDuration(minutes);
  const facts: [string, string][] = [];
  const add = (label: string, value: number | null, format: (v: number) => string) => {
    if (value !== null) facts.push([label, format(value)]);
  };
  const start = date(alert.window_start);
  const end = date(alert.window_end);

  if (alert.detector_type === "device_offline") {
    const seconds = number("seconds_since_last_seen");
    const limit = number("offline_threshold_seconds");
    const lastSeen = evidence.last_seen_at;
    add("Sem leituras ao abrir o aviso", seconds, (v) => duration(v / 60));
    return {
      description:
        seconds === null
          ? "O medidor deixou de mandar leituras."
          : `O medidor já estava há ${duration(seconds / 60)} sem mandar leituras quando o aviso foi aberto.`,
      when:
        typeof lastSeen === "string" && Number.isFinite(Date.parse(lastSeen))
          ? `Último sinal antes do aviso: ${date(lastSeen)}`
          : `Aviso registrado em ${date(alert.detected_at)}`,
      facts,
      why:
        limit === null
          ? null
          : `O aviso é aberto quando o medidor passa mais de ${duration(limit / 60)} sem mandar uma leitura.`,
      next: [
        "Veja se o medidor está ligado.",
        "Confira o Wi-Fi. Depois, veja em Medidores se o horário da última leitura mudou.",
      ],
    };
  }

  if (alert.detector_type === "continuous_flow" || alert.detector_type === "night_consumption") {
    const night = alert.detector_type === "night_consumption";
    const windowMinutes = (Date.parse(alert.window_end) - Date.parse(alert.window_start)) / 60_000;
    const minutes =
      number("observed_duration_minutes") ?? (windowMinutes > 0 ? windowMinutes : null);
    const minimum = number(night ? "threshold_liters_minute" : "minimum_flow_rate_liters_minute");
    const required = number("required_duration_minutes");
    const baseline = number("baseline_daytime_median_liters_minute");
    add("Tempo com água passando", minutes, duration);
    const flow = number("observed_flow_rate_liters_minute");
    add("Água por minuto, em média", flow, rate);
    return {
      description:
        flow !== null && minutes !== null
          ? `Passaram em média ${rate(flow)} por ${duration(minutes)}${night ? " durante a noite" : " sem parar"}.`
          : night
            ? "O medidor registrou consumo acima do esperado no horário noturno."
            : "O medidor registrou água passando sem parar.",
      when: start === end ? end : `De ${start} até ${end}`,
      facts,
      why:
        minimum !== null && required !== null
          ? `Este aviso aparece quando passam ${night ? "pelo menos" : "mais de"} ${rate(minimum)} por ${duration(required)} ou mais${night ? " entre 22h e 6h" : ""}.${baseline === null ? "" : ` Para comparar, o valor típico durante o dia foi ${rate(baseline)}.`}`
          : null,
      next: [
        night
          ? "Veja se alguma máquina ou irrigação estava programada para esse horário."
          : "Veja se havia torneira aberta, irrigação ou caixa-d’água enchendo.",
        "Se nada estiver em uso, feche as torneiras e veja se o medidor ainda mostra água passando.",
      ],
    };
  }

  if (alert.detector_type === "ml_anomaly") {
    const liters = number("volume_delta_liters", signals);
    const minutes = number("elapsed_minutes", signals);
    const flow = number("flow_rate_liters_minute", signals);
    const volume = (v: number) => `${v.toLocaleString("pt-BR", { maximumFractionDigits: 3 })} L`;
    add("Água nesse período", liters, volume);
    add("Por quanto tempo foi medido", minutes, duration);
    if (!facts.length) add("Água por minuto", flow, rate);
    return {
      description:
        liters !== null && minutes !== null
          ? `Passaram cerca de ${volume(liters)} em ${duration(minutes)}. Você reconhece esse uso de água?`
          : flow !== null
            ? `O medidor indicou ${rate(flow)} nesse horário. Você reconhece esse uso de água?`
            : "O medidor registrou um uso que vale conferir no horário abaixo.",
      when: `Horário da leitura: ${end}`,
      facts,
      why: "A leitura ficou parecida com exemplos de uso incomum que o sistema conhece. Veja se alguém usou água nesse horário. Esse aviso, sozinho, não confirma vazamento.",
      next: [
        `Confira se alguém usou água no horário da leitura (${end}).`,
        "Se ninguém usou água, feche as torneiras e veja no medidor se ainda passa água.",
      ],
    };
  }

  return {
    description: alert.reason,
    when: `Aviso registrado em ${date(alert.detected_at)}`,
    facts,
    why: null,
    next: ["Confira o horário e as leituras no detalhe do medidor."],
  };
}

function objectEvidence(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" ? (value as Record<string, unknown>) : {};
}

function formatObservedDuration(minutes: number): string {
  if (minutes >= 60) {
    const hours = minutes / 60;
    return `${hours.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} ${hours === 1 ? "hora" : "horas"}`;
  }
  return `${minutes.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} min`;
}

function groupConsumption(
  hourlyData: Array<{ hour: string; volume_liters: number | null; ml_flagged_liters: number }>,
  granularity: "dia" | "semana",
) {
  const byDay = new Map<string, { volume_liters: number | null; ml_flagged_liters: number }>();
  for (const point of hourlyData) {
    const day = point.hour.split(" ")[0];
    const previous = byDay.get(day) ?? { volume_liters: null, ml_flagged_liters: 0 };
    byDay.set(day, {
      volume_liters:
        point.volume_liters === null
          ? previous.volume_liters
          : (previous.volume_liters ?? 0) + point.volume_liters,
      ml_flagged_liters: previous.ml_flagged_liters + point.ml_flagged_liters,
    });
  }

  const days = Array.from(byDay, ([hour, totals]) => ({ hour, ...totals }));
  if (granularity === "dia") return days;

  const weeks = [];
  for (let end = days.length; end > 0; end -= 7) {
    const week = days.slice(Math.max(0, end - 7), end);
    const first = week[0].hour;
    const last = week[week.length - 1].hour;
    weeks.push({
      hour: first === last ? first : `${first}–${last}`,
      volume_liters: week.reduce<number | null>(
        (total, day) => (day.volume_liters === null ? total : (total ?? 0) + day.volume_liters),
        null,
      ),
      ml_flagged_liters: week.reduce((total, day) => total + day.ml_flagged_liters, 0),
    });
  }
  return weeks.reverse();
}

function ConsumptionLegend({
  total,
  flagged,
  totalLabel = "Consumo total",
  totalValue = total,
}: {
  total: number;
  flagged: number;
  totalLabel?: string;
  totalValue?: number;
}) {
  const share = total > 0 ? flagged / total : 0;
  return (
    <div className="consumption-legend">
      <dl>
        <div>
          <dt>
            <i aria-hidden="true" className="consumption-legend-total" />
            {totalLabel}
          </dt>
          <dd>{formatLiters(totalValue)}</dd>
        </div>
        <div>
          <dt>
            <i aria-hidden="true" className="consumption-legend-flagged" />
            Com aviso da análise
          </dt>
          <dd>
            {formatLiters(flagged)}
            {flagged > 0 &&
              ` (${share.toLocaleString("pt-BR", { style: "percent", maximumFractionDigits: 1 })})`}
          </dd>
        </div>
      </dl>
      <small>
        Água que passou nos períodos em que a análise automática gerou um aviso. Vale verificar, mas
        não confirma vazamento.
      </small>
    </div>
  );
}

function OverviewInsights({
  hours,
  hourlyData,
  hourlyLoading,
  hourlyError,
}: {
  hours: number;
  hourlyData: Array<{
    hour: string;
    periodHour: number;
    volume_liters: number | null;
    ml_flagged_liters: number;
  }>;
  hourlyLoading: boolean;
  hourlyError: string;
}) {
  const granularity = hours === 24 ? "hora" : hours === 168 ? "dia" : "semana";
  const chartData = granularity === "hora" ? hourlyData : groupConsumption(hourlyData, granularity);
  const chartTicks = chartData
    .filter((_point, index) => granularity !== "hora" || index % 4 === 0)
    .map((point) => point.hour);
  const hourlyPlot = chartData.map((point) => ({
    ...point,
    flaggedValue: point.ml_flagged_liters,
    chartValue: Math.max(0, (point.volume_liters ?? 0) - point.ml_flagged_liters),
  }));

  const observedHours = hourlyData.filter((point) => point.volume_liters !== null).length;
  let recordedTotal = 0;
  let flaggedTotal = 0;
  const cumulative = chartData.map((point) => {
    recordedTotal += point.volume_liters ?? 0;
    flaggedTotal += point.ml_flagged_liters;
    return {
      hour: point.hour,
      total: point.volume_liters === null ? null : recordedTotal,
      flagged: point.volume_liters === null ? null : flaggedTotal,
    };
  });
  const periods = ["Madrugada", "Manhã", "Tarde", "Noite"].map((label, index) => {
    const hours = hourlyData.filter((point) => Math.floor(point.periodHour / 6) === index);
    const observed = hours.filter((point) => point.volume_liters !== null);
    const value = observed.reduce((sum, point) => sum + (point.volume_liters ?? 0), 0);
    return {
      label,
      value,
      display: observed.length ? formatLiters(value) : "Sem dados",
    };
  });

  return (
    <div className="overview-insights-grid">
      <article className="overview-insight-card">
        <div className="overview-insight-heading">
          <h3>{granularity === "hora" ? "Consumo por horário" : `Consumo por ${granularity}`}</h3>
          <span>{consumptionWindowLabel(hours)} · litros</span>
        </div>
        {hourlyLoading ? (
          <p className="overview-insight-message" role="status">
            Carregando consumo…
          </p>
        ) : hourlyError ? (
          <p className="overview-insight-message" role="alert">
            Não foi possível carregar o consumo por horário.
          </p>
        ) : hourlyPlot.length === 0 ? (
          <p className="overview-insight-message">Sem leituras neste período.</p>
        ) : (
          <div
            className="overview-insight-chart"
            role="img"
            aria-label={`Consumo em litros por ${granularity}. ${consumptionWindowLabel(hours)}. Total de ${formatLiters(recordedTotal)}, sendo ${formatLiters(flaggedTotal)} com aviso da análise. Marcas cinza indicam períodos sem dados suficientes.`}
          >
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={hourlyPlot} margin={{ top: 8, right: 4, left: -20, bottom: 0 }}>
                <CartesianGrid vertical={false} stroke="var(--chart-grid)" strokeDasharray="3 6" />
                <XAxis
                  dataKey="hour"
                  axisLine={false}
                  tickLine={false}
                  tick={{ fill: "var(--muted)", fontSize: 11 }}
                  interval="preserveStartEnd"
                  minTickGap={36}
                  ticks={chartTicks}
                />
                <YAxis
                  axisLine={false}
                  tickLine={false}
                  tick={{ fill: "var(--muted)", fontSize: 11 }}
                />
                <Tooltip
                  cursor={false}
                  formatter={(value, name, item) => [
                    item.payload?.volume_liters == null
                      ? "Sem dados suficientes"
                      : Number(value).toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + " L",
                    name,
                  ]}
                  labelFormatter={(hour) => (hours === 24 ? `${hour}h` : String(hour))}
                  contentStyle={{
                    borderRadius: 12,
                    borderColor: "var(--line)",
                    background: "var(--surface)",
                    color: "var(--ink)",
                  }}
                />
                <Bar
                  dataKey="chartValue"
                  name="Sem aviso da análise"
                  stackId="consumo"
                  fill="var(--accent)"
                  minPointSize={(value) => (value === 0 ? 3 : 0)}
                  activeBar={false}
                  radius={[4, 4, 0, 0]}
                >
                  {hourlyPlot.map((point, index) => (
                    <Cell
                      key={index}
                      fill={point.volume_liters === null ? "var(--muted)" : "var(--accent)"}
                      fillOpacity={point.volume_liters === null ? 0.45 : 1}
                    />
                  ))}
                </Bar>
                <Bar
                  dataKey="flaggedValue"
                  name="Com aviso da análise"
                  stackId="consumo"
                  fill="var(--warm)"
                  activeBar={false}
                  radius={[4, 4, 0, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
        {!hourlyLoading && !hourlyError && hourlyPlot.length > 0 && (
          <ConsumptionLegend
            total={recordedTotal}
            flagged={flaggedTotal}
            totalLabel="Sem aviso da análise"
            totalValue={Math.max(0, recordedTotal - flaggedTotal)}
          />
        )}
      </article>
      {!hourlyLoading && !hourlyError && hourlyData.length > 0 && (
        <>
          <article className="overview-insight-card">
            <div className="overview-insight-heading">
              <h3>Consumo acumulado</h3>
              <span>{consumptionWindowLabel(hours)} · litros</span>
            </div>
            {observedHours === 0 ? (
              <p className="overview-insight-message">
                Sem dados suficientes para somar o consumo.
              </p>
            ) : (
              <>
                <div
                  className="overview-insight-chart"
                  role="img"
                  aria-label={`Total registrado: ${formatLiters(recordedTotal)}. Com aviso da análise: ${formatLiters(flaggedTotal)}`}
                >
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart
                      data={cumulative}
                      margin={{ top: 8, right: 4, left: -20, bottom: 0 }}
                    >
                      <CartesianGrid vertical={false} stroke="var(--chart-grid)" />
                      <XAxis
                        dataKey="hour"
                        axisLine={false}
                        tickLine={false}
                        interval="preserveStartEnd"
                        minTickGap={36}
                        ticks={chartTicks}
                        tick={{ fill: "var(--muted)", fontSize: 11 }}
                      />
                      <YAxis
                        axisLine={false}
                        tickLine={false}
                        tick={{ fill: "var(--muted)", fontSize: 11 }}
                      />
                      <Tooltip
                        cursor={{ stroke: "var(--line)", strokeDasharray: "3 3" }}
                        formatter={(value, name) => [
                          value == null
                            ? "Sem dados suficientes"
                            : `${Number(value).toLocaleString("pt-BR", {
                                maximumFractionDigits: 3,
                              })} L`,
                          name,
                        ]}
                        labelFormatter={(hour) => (hours === 24 ? `${hour}h` : String(hour))}
                        contentStyle={{
                          borderRadius: 12,
                          borderColor: "var(--line)",
                          background: "var(--surface)",
                          color: "var(--ink)",
                        }}
                      />
                      <Area
                        type="stepAfter"
                        dataKey="total"
                        name="Consumo total"
                        stroke="var(--accent-strong)"
                        fill="var(--accent-soft)"
                        activeDot={{
                          r: 4,
                          fill: "var(--accent-strong)",
                          stroke: "var(--surface)",
                          strokeWidth: 2,
                        }}
                      />
                      <Area
                        type="stepAfter"
                        dataKey="flagged"
                        name="Com aviso da análise"
                        stroke="var(--warm)"
                        strokeDasharray="5 4"
                        fill="var(--warm)"
                        fillOpacity={0.22}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
                <small>
                  {formatLiters(recordedTotal)} somados nas horas com dados, sendo{" "}
                  {formatLiters(flaggedTotal)} com aviso da análise.
                </small>
              </>
            )}
          </article>
          <InsightBreakdown hours={hours} title="Consumo por período do dia" rows={periods} />
          <article className="overview-insight-card">
            <div className="overview-insight-heading">
              <h3>Horas com dados de consumo</h3>
              <span>{consumptionWindowLabel(hours)}</span>
            </div>
            <div className="consumption-coverage">
              <div className="consumption-coverage-chart" aria-hidden="true">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={[
                        { name: "Com dados", value: observedHours },
                        { name: "Dados insuficientes", value: hourlyData.length - observedHours },
                      ]}
                      dataKey="value"
                      innerRadius="74%"
                      outerRadius="94%"
                      startAngle={90}
                      endAngle={-270}
                      stroke="none"
                      isAnimationActive={false}
                    >
                      <Cell fill="var(--accent)" />
                      <Cell fill="var(--line)" />
                    </Pie>
                  </PieChart>
                </ResponsiveContainer>
                <div className="consumption-coverage-total">
                  <strong>
                    {observedHours} de {hourlyData.length} h
                  </strong>
                  <span>com dados</span>
                </div>
              </div>
              <dl className="consumption-coverage-legend">
                <div>
                  <dt>
                    <i aria-hidden="true" />
                    Com dados
                  </dt>
                  <dd>{observedHours} h</dd>
                </div>
                <div>
                  <dt>
                    <i className="coverage-missing" aria-hidden="true" />
                    Dados insuficientes
                  </dt>
                  <dd>{hourlyData.length - observedHours} h</dd>
                </div>
              </dl>
            </div>
          </article>
        </>
      )}
    </div>
  );
}
function consumptionWindowLabel(hours: number): string {
  return hours === 24 ? "Últimas 24 horas completas" : `Últimos ${hours / 24} dias`;
}
function formatLiters(value: number) {
  return `${value.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} L`;
}

function InsightBreakdown({
  hours,
  title,
  rows,
}: {
  hours: number;
  title: string;
  rows: Array<{ label: string; value: number; display: string }>;
}) {
  const maximum = Math.max(1, ...rows.map((row) => row.value));
  return (
    <article className="overview-insight-card">
      <div className="overview-insight-heading">
        <h3>{title}</h3>
        <span>{consumptionWindowLabel(hours)}</span>
      </div>
      <ul className="insight-breakdown">
        {rows.map((row) => (
          <li key={row.label}>
            <div>
              <span>{row.label}</span>
              <strong>{row.display}</strong>
            </div>
            <span className="insight-breakdown-track" aria-hidden="true">
              <span style={{ width: `${(row.value / maximum) * 100}%` }} />
            </span>
          </li>
        ))}
      </ul>
    </article>
  );
}

function Metric({
  label,
  value,
  note,
  unit,
  featured = false,
  attention = false,
  actionLabel,
  onAction,
}: {
  label: string;
  value: string;
  note?: string;
  unit?: string;
  featured?: boolean;
  attention?: boolean;
  actionLabel?: string;
  onAction?: () => void;
}) {
  const metricValue = (
    <p className={attention ? "metric-value metric-value--attention" : "metric-value"}>
      {value}
      {unit && <span>{unit}</span>}
    </p>
  );

  return (
    <article className={`metric-card${featured ? " metric-card--featured" : ""}`}>
      <span className="metric-label">{label}</span>
      {actionLabel && onAction ? (
        <div className="metric-value-row">
          {metricValue}
          <button type="button" className="metric-action" onClick={onAction}>
            {actionLabel}
          </button>
        </div>
      ) : (
        metricValue
      )}
      {note && <span className="metric-note">{note}</span>}
      {featured && (
        <span className="metric-spark" aria-hidden="true">
          ↗
        </span>
      )}
    </article>
  );
}

function LoadingCard() {
  return (
    <div className="surface loading-card" role="status">
      <span className="loading-wave" aria-hidden="true">
        ≈
      </span>
      Carregando seus dados…
    </div>
  );
}

function toSettingsDraft(property: Property): PropertySettingsDraft {
  return {
    name: property.name,
    address: property.address ?? "",
    flowThreshold: String(property.continuous_flow_threshold_liters_minute),
    flowDuration: String(property.continuous_flow_duration_minutes),
    lateWindow: String(property.late_reading_window_days),
  };
}

function PropertySettingsForm({
  property,
  onSave,
  onArchive,
}: {
  property: Property;
  onArchive?: () => Promise<void>;
  onSave: (patch: PropertyPatch) => Promise<Property>;
}) {
  const [confirmArchive, setConfirmArchive] = useState(false);
  const archiveDialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (confirmArchive) archiveDialog.current?.showModal();
    else archiveDialog.current?.close();
  }, [confirmArchive]);
  const [archiving, setArchiving] = useState(false);

  async function archive() {
    if (!onArchive || archiving) return;
    setFeedback(null);
    setArchiving(true);
    try {
      await onArchive();
      setConfirmArchive(false);
    } catch (caught) {
      setFeedback({
        kind: "error",
        message:
          caught instanceof Error ? caught.message : "Não foi possível arquivar a propriedade.",
      });
    } finally {
      setArchiving(false);
    }
  }

  const [draft, setDraft] = useState(() => toSettingsDraft(property));
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: "success" | "error"; message: string } | null>(
    null,
  );
  useEffect(() => {
    if (feedback?.kind !== "success") return;
    const timer = window.setTimeout(() => {
      setFeedback((current) => (current === feedback ? null : current));
    }, SUCCESS_NOTICE_DURATION_MS);
    return () => window.clearTimeout(timer);
  }, [feedback]);
  const update = (field: keyof PropertySettingsDraft, value: string) =>
    setDraft((current) => ({ ...current, [field]: value }));
  const flowDurationMinutes = Number(draft.flowDuration);
  const showDurationInHours = flowDurationMinutes >= 60 && flowDurationMinutes % 60 === 0;
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setFeedback(null);
    try {
      const updated = await onSave({
        name: draft.name.trim(),
        address: draft.address.trim() || null,
        continuous_flow_threshold_liters_minute: Number(draft.flowThreshold),
        continuous_flow_duration_minutes: Number(draft.flowDuration),
        late_reading_window_days: Number(draft.lateWindow),
      });
      setDraft(toSettingsDraft(updated));
      setFeedback({ kind: "success", message: "Configurações da propriedade salvas." });
    } catch (caught) {
      setFeedback({
        kind: "error",
        message:
          caught instanceof Error ? caught.message : "Não foi possível salvar as configurações.",
      });
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="surface settings-card" aria-labelledby="settings-title">
      <h2 id="settings-title">Sobre a propriedade</h2>
      {feedback && (
        <p
          role={feedback.kind === "error" ? "alert" : "status"}
          className={`form-notice form-notice--${feedback.kind}`}
        >
          {feedback.message}
        </p>
      )}
      <form className="settings-form" onSubmit={(event) => void submit(event)}>
        <div className="settings-grid">
          <label className="field">
            Nome da propriedade
            <input
              value={draft.name}
              onChange={(event) => update("name", event.target.value)}
              maxLength={120}
              required
            />
          </label>
          <label className="field">
            <span className="field-label-row">
              Endereço <span className="settings-optional">(opcional)</span>
            </span>
            <input
              value={draft.address}
              onChange={(event) => update("address", event.target.value)}
              maxLength={300}
              placeholder="Rua, número, cidade"
            />
          </label>
          <label className="field">
            Vazão mínima para gerar aviso (L/min)
            <input
              className="settings-number"
              type="number"
              min="0.001"
              max="999999999.999"
              step="0.001"
              value={draft.flowThreshold}
              onChange={(event) => update("flowThreshold", event.target.value)}
              required
            />
            <span className="field-hint">
              É a quantidade de água que passa por minuto. O aviso considera valores acima desse
              limite.
            </span>
          </label>
          <label className="field">
            Tempo de fluxo contínuo para avisar (minutos)
            <input
              className="settings-number"
              type="number"
              min="1"
              max="10080"
              step="1"
              value={draft.flowDuration}
              onChange={(event) => update("flowDuration", event.target.value)}
              required
            />
            <span className="field-hint">
              A água precisa passar sem parar, acima da vazão mínima, por esse tempo.
              {showDurationInHours && ` Equivale a ${formatObservedDuration(flowDurationMinutes)}.`}
            </span>
          </label>
          <label className="field">
            Prazo para aceitar leituras atrasadas (dias)
            <input
              className="settings-number"
              type="number"
              min="1"
              max="30"
              step="1"
              value={draft.lateWindow}
              onChange={(event) => update("lateWindow", event.target.value)}
              required
            />
            <span className="field-hint">
              Leituras enviadas com atraso só são aceitas dentro desse prazo, contado desde o
              registro.
            </span>
          </label>
        </div>
        <div className="settings-actions">
          {onArchive && (
            <button
              type="button"
              className="button button--quiet"
              disabled={saving || archiving}
              aria-expanded={confirmArchive}
              data-action="archive-property"
              aria-controls={confirmArchive ? "property-archive-confirm" : undefined}
              onClick={() => setConfirmArchive(true)}
            >
              Arquivar propriedade
            </button>
          )}
          <button
            type="button"
            className="button button--quiet"
            disabled={saving || archiving}
            onClick={() => {
              setDraft(toSettingsDraft(property));
              setFeedback(null);
            }}
          >
            Descartar alterações
          </button>
          <button type="submit" className="button button--primary" disabled={saving || archiving}>
            {saving ? "Salvando…" : "Salvar configurações"}
            <span aria-hidden="true">→</span>
          </button>
        </div>
      </form>
      {onArchive && (
        <dialog
          ref={archiveDialog}
          onClick={(event) => {
            if (archiving || event.target !== event.currentTarget) return;
            const bounds = event.currentTarget.getBoundingClientRect();
            if (
              event.clientX < bounds.left ||
              event.clientX > bounds.right ||
              event.clientY < bounds.top ||
              event.clientY > bounds.bottom
            )
              setConfirmArchive(false);
          }}
          onCancel={(event) => {
            if (archiving) event.preventDefault();
            else setConfirmArchive(false);
          }}
          onClose={() => setConfirmArchive(false)}
          id="property-archive-confirm"
          className="property-archive-dialog"
          aria-labelledby="property-archive-title"
          aria-describedby="property-archive-question"
        >
          <h2 id="property-archive-title">Arquivar propriedade?</h2>
          <p id="property-archive-question">
            <strong>{property.name}</strong> deixará de aparecer na lista de propriedades. O
            histórico será preservado.
          </p>
          <div className="property-archive-dialog-actions">
            <button
              type="button"
              className="button button--quiet"
              autoFocus
              disabled={archiving}
              onClick={() => setConfirmArchive(false)}
            >
              Cancelar
            </button>
            <button
              type="button"
              className="button property-archive-confirm"
              disabled={archiving || saving}
              onClick={() => void archive()}
            >
              {archiving ? "Arquivando…" : "Confirmar arquivamento"}
            </button>
          </div>
        </dialog>
      )}
    </section>
  );
}

function AlertDetail({
  alert,
  timezone,
  notice,
  busy,
  onBack,
  onAcknowledge,
  onResolve,
  onFalsePositive,
}: {
  alert: Alert;
  timezone?: string;
  notice: string;
  busy: boolean;
  onBack: () => void;
  onAcknowledge: () => void;
  onResolve: () => void;
  onFalsePositive: () => void;
}) {
  const story = alertStory(alert, timezone);
  const statusText =
    alert.status === "open"
      ? "Precisa de atenção"
      : alert.status === "acknowledged"
        ? "Aviso visto"
        : alert.status === "resolved"
          ? "Aviso resolvido"
          : "Aviso marcado como incorreto";
  return (
    <div className="alert-detail-page">
      <button type="button" className="button button--quiet alert-back-button" onClick={onBack}>
        <span aria-hidden="true">←</span> Voltar aos avisos
      </button>
      {notice && (
        <p role="status" className="form-notice form-notice--success alert-detail-notice">
          {notice}
        </p>
      )}
      <section className="surface alert-detail-card" aria-labelledby="alert-detail-title">
        <div className="alert-detail-heading">
          <h2 id="alert-detail-title">O que aconteceu</h2>
          <span
            className={
              alert.status === "open"
                ? "severity-badge severity-badge--medium"
                : `alert-status alert-status--${alert.status}`
            }
          >
            {statusText}
          </span>
        </div>
        <div className="alert-detail-layout">
          <div>
            <p className="alert-detail-description">{story.description}</p>
            <p className="alert-observed-period">{story.when}</p>
            {story.facts.length > 0 && (
              <dl className="alert-plain-facts">
                {story.facts.map(([label, value]) => (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd>{value}</dd>
                  </div>
                ))}
              </dl>
            )}
          </div>
          <div className="alert-next-actions">
            <h3>O que fazer agora</h3>
            <ol>
              {story.next.map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ol>
          </div>
        </div>
        {story.why && (
          <details className="alert-evidence">
            <summary>Como o aviso foi gerado</summary>
            <p>{story.why}</p>
          </details>
        )}
      </section>
      {(alert.status === "open" || alert.status === "acknowledged") && (
        <div className="alert-detail-actions">
          {alert.status === "open" && (
            <button
              type="button"
              className="button button--primary"
              disabled={busy}
              onClick={onAcknowledge}
            >
              {busy ? "Salvando…" : "Reconhecer aviso"}
            </button>
          )}
          <button
            type="button"
            className="button button--primary"
            disabled={busy}
            onClick={onResolve}
          >
            Marcar como resolvido
          </button>
          <button
            type="button"
            className="button button--quiet alert-false-positive"
            disabled={busy}
            onClick={onFalsePositive}
          >
            Marcar como falso positivo
          </button>
        </div>
      )}
    </div>
  );
}
