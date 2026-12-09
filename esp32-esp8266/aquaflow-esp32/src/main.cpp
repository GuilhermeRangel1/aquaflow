#include <Arduino.h>
#include <WiFi.h>
#include <time.h>

#include "config.h"
#include "secrets.h"
#include "flow_sensor.h"
#include "telemetry_client.h"

namespace {

FlowSensor flowSensor;
TelemetryClient telemetryClient;
unsigned long lastSampleAt = 0;

// Reiniciar e a forma mais segura de sair de um estado de rede travado: o boot refaz
// Wi-Fi, NTP e MQTT do zero. O volume acumulado volta a zero, e o servidor ja trata
// isso como reinicio do contador. A fila local, que fica na memoria, e perdida.
[[noreturn]] void restartBoard(const char *reason) {
    Serial.printf("\nReiniciando a placa: %s\n", reason);
    Serial.flush();
    delay(200);
    ESP.restart();
    while (true) {
    }
}

void connectWiFi() {
    WiFi.mode(WIFI_STA);
    WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
    Serial.printf("Conectando ao WiFi \"%s\"", WIFI_SSID);
    unsigned long startedAt = millis();
    while (WiFi.status() != WL_CONNECTED) {
        if (millis() - startedAt >= WIFI_CONNECT_TIMEOUT_MS) {
            restartBoard("sem Wi-Fi dentro do tempo limite");
        }
        delay(500);
        Serial.print(".");
    }
    Serial.printf("\nWiFi conectado, IP %s\n", WiFi.localIP().toString().c_str());
}

// O backend exige recorded_at com timezone; sincronizamos via NTP para obter UTC real.
void syncTime() {
    configTime(0, 0, "pool.ntp.org", "time.nist.gov");
    Serial.print("Sincronizando horario via NTP");
    unsigned long startedAt = millis();
    time_t now = time(nullptr);
    while (now < 24 * 3600) {
        if (millis() - startedAt >= NTP_SYNC_TIMEOUT_MS) {
            restartBoard("sem horario via NTP dentro do tempo limite");
        }
        delay(500);
        Serial.print(".");
        now = time(nullptr);
    }
    Serial.println("\nHorario sincronizado.");
}

String isoTimestampNow() {
    time_t now = time(nullptr);
    struct tm utc;
    gmtime_r(&now, &utc);
    char buffer[25];
    strftime(buffer, sizeof(buffer), "%Y-%m-%dT%H:%M:%SZ", &utc);
    return String(buffer);
}

// event_id so precisa ser unico por dispositivo; combina epoch + millis do boot.
String nextEventId() {
    return String(DEVICE_SERIAL) + "-" + String((unsigned long)time(nullptr)) + "-" +
           String(millis());
}

} // namespace

void setup() {
    Serial.begin(115200);
    connectWiFi();
    syncTime();
    flowSensor.begin(FLOW_SENSOR_PIN, FLOW_PULSES_PER_LITER);
    telemetryClient.begin(MQTT_BROKER_HOST, MQTT_BROKER_PORT, MQTT_PUBLISH_USER,
                          MQTT_PUBLISH_PASSWORD, DEVICE_SERIAL, DEVICE_KEY);
    lastSampleAt = millis();
}

void loop() {
    if (WiFi.status() != WL_CONNECTED) {
        connectWiFi();
    }

    telemetryClient.flushPending();

    unsigned long now = millis();
    if (now - telemetryClient.lastDeliveredAt() >= MAX_TIME_WITHOUT_DELIVERY_MS) {
        restartBoard("nenhuma leitura confirmada pelo broker no tempo limite");
    }
    if (now - lastSampleAt >= SAMPLE_INTERVAL_MS) {
        unsigned long elapsed = now - lastSampleAt;
        lastSampleAt = now;

        TelemetryReading reading;
        reading.eventId = nextEventId();
        reading.recordedAtIso = isoTimestampNow();
        reading.cumulativeVolumeLiters = flowSensor.cumulativeLiters();
        reading.flowRateLitersMinute = flowSensor.instantaneousFlowLitersPerMinute(elapsed);
        reading.signalDbm = WiFi.RSSI();
        flowSensor.resetInterval();

        SendResult result = telemetryClient.send(reading);
        if (result == SendResult::NetworkError) {
            Serial.println("Sem conexao/PUBACK do broker ao publicar; adicionando a fila local.");
            telemetryClient.enqueuePending(reading);
        } else {
            // Publicado com PUBACK do broker. A validacao de contrato e de credencial
            // (device-key) acontece no servidor (ingestor + API); nao e observavel aqui.
            // Pulsos crus no log para calibracao: passe um volume conhecido e
            // divida estes pulsos acumulados pelos litros reais (ver README).
            Serial.printf("Leitura publicada: %s L acumulados, %s L/min, %lu pulsos acumulados\n",
                           String(reading.cumulativeVolumeLiters, 3).c_str(),
                           String(reading.flowRateLitersMinute, 3).c_str(),
                           flowSensor.cumulativePulses());
        }
    }
}
