#pragma once

#include <stddef.h>
#include <stdint.h>

// Pino digital conectado ao sinal de pulso do sensor de vazao (ex.: YF-S201/YF-S401).
constexpr int FLOW_SENSOR_PIN = 27;

// Pulsos por litro do sensor de vazao. Ajuste conforme a folha de dados do sensor usado.
constexpr float FLOW_PULSES_PER_LITER = 450.0f;

// Intervalo entre leituras publicadas no broker, em milissegundos.
constexpr unsigned long SAMPLE_INTERVAL_MS = 5000;

// Tamanho da fila local usada quando a publicacao MQTT falha (sem conexao ou sem PUBACK).
constexpr size_t PENDING_QUEUE_SIZE = 20;

// Porta TCP do broker MQTT. 1883 e MQTT sem TLS, usado no prototipo local.
constexpr int MQTT_BROKER_PORT = 1883;

// QoS de publicacao. 1 garante PUBACK do broker (entrega ao menos uma vez).
constexpr int MQTT_PUBLISH_QOS = 1;

// Tempo maximo de espera pelo PUBACK de uma publicacao QoS 1, em milissegundos.
// Sem PUBACK dentro desse prazo a leitura vai para a fila local e e reenviada.
constexpr unsigned long MQTT_PUBLISH_TIMEOUT_MS = 10000;

// Recuperacao automatica: a placa reinicia em vez de ficar parada com a luz acesa.
// Tempo maximo para conectar ao Wi-Fi antes de reiniciar, em milissegundos.
constexpr unsigned long WIFI_CONNECT_TIMEOUT_MS = 30000;
// Tempo de espera pelo NTP da internet antes de pedir o horario ao servidor AquaFlow.
constexpr unsigned long NTP_SYNC_TIMEOUT_MS = 10000;
// Tempo maximo para obter o horario (NTP ou servidor) antes de reiniciar, em milissegundos.
constexpr unsigned long TIME_SYNC_TIMEOUT_MS = 30000;
// Plano B do relogio: porta HTTP do servidor AquaFlow na mesma maquina do broker
// (MQTT_BROKER_HOST). 3000 e a interface web, ja aberta na rede local; a placa so le o
// cabecalho "Date" da resposta. A API (8000) so escuta em 127.0.0.1 e nao serve aqui.
constexpr uint16_t SERVER_TIME_HTTP_PORT = 3000;
// Prazo de cada tentativa de ler o horario do servidor, em milissegundos.
constexpr unsigned long SERVER_TIME_HTTP_TIMEOUT_MS = 3000;
// Tempo maximo sem nenhuma leitura confirmada pelo broker antes de reiniciar.
// Cobre quedas de rede ou do broker das quais a placa nao se recupera sozinha.
constexpr unsigned long MAX_TIME_WITHOUT_DELIVERY_MS = 120000;

// Prefixo e sufixo do topico de telemetria: aquaflow/v1/devices/{serial}/telemetry.
// O {serial} e inserido como um unico segmento, codificado em URL (ver telemetry_client).
constexpr const char *MQTT_TOPIC_PREFIX = "aquaflow/v1/devices/";
constexpr const char *MQTT_TOPIC_SUFFIX = "/telemetry";
