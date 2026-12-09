# Contrato MQTT de telemetria

O MQTT é um transporte adicional de aquisição. O consumidor encaminha cada mensagem à ingestão HTTP existente, que continua responsável por validar a chave do medidor, a janela temporal, a idempotência e a persistência no PostgreSQL. O firmware ESP32 publica por MQTT; a ingestão HTTP direta continua disponível para testes.

O contrato e o broker fazem parte do protótipo local e podem ser demonstrados com o publicador de teste do Compose ou com o firmware ESP32. A conexão física foi exercitada na rede local ([registro](validacao-integracao.md#esp32-físico-24112026)); ela não usa TLS nem credencial por dispositivo no broker.

## Broker local

- O Compose inicia Mosquitto 2 na porta 1883 e publica essa porta no host. O ensaio com o ESP32 físico usou o IPv4 do computador na rede local.
- Conexões anônimas são recusadas. O usuário `aquaflow-publisher` pode publicar nos tópicos de telemetria; `aquaflow-ingestor` só pode lê-los.
- As senhas locais vêm de `MQTT_PUBLISH_PASSWORD` e `MQTT_INGEST_PASSWORD`. Os padrões do Compose servem apenas para desenvolvimento; defina valores próprios em variáveis de ambiente.
- O broker persiste sessões e mensagens pendentes no volume `aquaflow-mqtt`.

## Publicação

| Campo | Valor |
| --- | --- |
| Protocolo | MQTT v5 |
| Tópico | `aquaflow/v1/devices/{serial}/telemetry` |
| Identificador no tópico | Número de série codificado como um único segmento URL |
| QoS | 1 |
| Retain | `false` |
| Propriedade MQTT v5 | Uma `UserProperty` chamada `device-key`, com a chave individual do medidor |
| Corpo | JSON com o mesmo schema de `POST /api/v1/ingestion/telemetry` |

O campo `device_serial` do JSON deve corresponder ao serial do tópico. O corpo contém `event_id`, `recorded_at` com fuso e pelo menos `cumulative_volume_liters` ou `flow_rate_liters_minute`. As unidades são litros e litros por minuto. Metadados opcionais: `battery_percent`, `signal_dbm` e `firmware_version`. O corpo não contém a chave.

Reenvie o mesmo `event_id` e conteúdo em caso de dúvida sobre a entrega. O PUBACK que o firmware recebe confirma o recebimento no broker. Na etapa seguinte, o consumidor confirma ao broker a mensagem após a API responder `202` com `accepted` ou `duplicate`. Mensagens inválidas e erros HTTP 4xx são confirmados e descartados, com registro do motivo sem payload ou credencial. Falhas de rede ou HTTP 5xx deixam a mensagem sem confirmação para nova tentativa. A restrição única de `device_id` e `event_id` no banco evita duplicidade.

## Ensaio e teste de integração

Para demonstrar com o sensor, siga o [guia de firmware do ESP32](../esp32-esp8266/aquaflow-esp32/README.md). O teste de integração publica em um banco separado do painel:

```powershell
docker compose -p aquaflow-mqtt-test -f docker-compose.yml -f docker-compose.test.yml --profile test run --build --rm mqtt-e2e
docker compose -p aquaflow-mqtt-test -f docker-compose.yml -f docker-compose.test.yml --profile test down --volumes
```

O teste cria um medidor no banco isolado, publica e reenvia o mesmo evento, consulta a leitura pela API e retira o medidor ao terminar. O segundo comando remove os contêineres e o volume exclusivos do teste.

## Limites atuais

O broker local usa credenciais de desenvolvimento compartilhadas para a função de publicação e TCP sem TLS na porta publicada no host. Para conectar ESP32 por outra rede, configurar TLS e credenciais de publicação por dispositivo, com ACL específica por tópico. A chave individual da API continua necessária em cada publicação.


## Demonstração com IPv6

Use o Compose complementar para criar uma rede IPv4/IPv6. O Mosquitto atende as duas famílias no mesmo listener e aplica as mesmas credenciais e ACLs.

Para testar a publicação e persistência em um ambiente separado, com um publicador simulado, rode na raiz:

```powershell
docker compose -p aquaflow-ipv6 -f docker-compose.yml -f docker-compose.test.yml -f docker-compose.ipv6.yml --profile test up --build -d mqtt-test-api mqtt-test-broker mqtt-test-ingestor
$broker = docker compose -p aquaflow-ipv6 -f docker-compose.yml -f docker-compose.test.yml -f docker-compose.ipv6.yml --profile test ps -q mqtt-test-broker
$ipv6 = docker inspect -f '{{range .NetworkSettings.Networks}}{{.GlobalIPv6Address}}{{end}}' $broker
if ($ipv6 -notmatch ':') { throw 'O broker não recebeu endereço IPv6.' }
docker compose -p aquaflow-ipv6 -f docker-compose.yml -f docker-compose.test.yml -f docker-compose.ipv6.yml --profile test run --build --rm -e "MQTT_HOST=$ipv6" mqtt-e2e python -m pytest -q tests/test_mqtt_compose_flow.py -k published
```

O teste conecta ao endereço IPv6 literal do broker, publica uma leitura e confirma pela API que a leitura foi persistida uma única vez. A verificação cobre o trecho publicador MQTT → broker por IPv6. A conexão da placa ESP32 física pelo IPv6 da rede local precisa de ensaio próprio.
