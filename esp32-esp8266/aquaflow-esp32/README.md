# Firmware AquaFlow (ESP32-WROOM-32)

O firmware lê os pulsos do sensor, acumula volume e publica as leituras conforme o
[contrato MQTT do protótipo local](../../docs/contrato-mqtt.md). O consumidor
(`mqtt_ingestor`) encaminha cada mensagem à mesma API de ingestão HTTP, que valida a
chave e o timestamp, trata reenvios e persiste a leitura. O [estado do projeto](../../docs/estado-do-projeto.md#diferenças-entre-a-especificação-e-o-protótipo-local)
registra a diferença entre o transporte implementado e o previsto na especificação.
O [ensaio com ESP32 e YF-S201](../../docs/validacao-integracao.md#esp32-físico-24112026) verificou o caminho do sensor à inferência e ao painel com estímulo por sopro. Faltam o ensaio com água e a verificação física da recuperação após perda de conexão.

## Transporte MQTT

- Protocolo **MQTT v5** (cliente `esp-mqtt` do ESP-IDF, via `mqtt_client.h`/`mqtt5_client.h`).
  O MQTT 5 e habilitado por `sdkconfig.defaults` (`CONFIG_MQTT_PROTOCOL_5=y`) — ver "Build".
- Topico `aquaflow/v1/devices/{serial}/telemetry`, com o serial codificado em URL como
  um unico segmento (igual ao publicador de referencia).
- **QoS 1** e `retain` falso. O corpo e o mesmo JSON de
  `POST /api/v1/ingestion/telemetry` (sem campos extras: o schema usa `extra="forbid"`).
- A chave do medidor viaja **apenas** na user property MQTT v5 `device-key`, nunca no corpo.
- O firmware so observa o PUBACK do broker (recebimento). A validacao de contrato e de
  credencial acontece no servidor; mensagens invalidas sao descartadas la, com registro
  do motivo. Sem conexao ou sem PUBACK no prazo, a leitura vai para a fila local e e
  reenviada com o **mesmo** `event_id` (o ingestor deduplica por `device_id` + `event_id`).
- Credenciais e host do broker ficam em `include/secrets.h`; porta e QoS em `include/config.h`.
- **Recuperacao automatica** (a partir da versao 0.2.0): a placa reinicia sozinha se nao
  conectar ao Wi-Fi em 30 s, se nao obtiver o horario em 30 s ou se passar 2 minutos
  sem nenhuma leitura confirmada pelo broker. Sem isso, uma queda de rede podia deixar a
  placa parada com a luz acesa e sem enviar nada. O monitor serial mostra o motivo antes
  de reiniciar ("Reiniciando a placa: ..."). Os prazos ficam em `include/config.h`.
- **Horario pelo servidor** (a partir da versao 0.2.1): a placa tenta o NTP da internet por
  10 s. Se ele nao responder, pede o horario ao servidor AquaFlow na rede local: le o
  cabecalho HTTP `Date` da interface web, na porta 3000 do mesmo IP do broker
  (`MQTT_BROKER_HOST`). O relogio desse computador ja e sincronizado pelo sistema. O NTP
  continua tentando em segundo plano e corrige o relogio quando responder. O monitor
  serial mostra "Horario obtido do servidor AquaFlow." quando o plano B e usado.

## Pre-requisitos

- [PlatformIO](https://platformio.org/) (extensao do VS Code ou `pip install platformio`).
- Placa ESP32-WROOM-32 com 4 MB de flash e um sensor de vazao por pulso (ex.: YF-S201/YF-S401) no GPIO 27 por padrão, definido em `include/config.h`. A ligação do YF-S201 está no [diagrama eletrônico](../../schematics/README.md).
- Um dispositivo ja cadastrado via `POST /api/v1/devices` na API do AquaFlow, com a chave anotada (ela so e exibida uma vez).
  Cadastre `expected_interval_seconds: 5` para o intervalo padrão do firmware. O worker de ML usa essa configuração para agregar as leituras em janelas de cinco minutos.
- O broker MQTT acessivel na rede. No prototipo local, suba o Compose e exponha a porta
  do broker (`docker compose` ja publica `1883:1883`); use o IP da maquina do Docker em
  `MQTT_BROKER_HOST`.

## Configuracao

1. Copie `include/secrets.example.h` para `include/secrets.h` (arquivo ignorado pelo git).
2. Preencha `WIFI_SSID`, `WIFI_PASSWORD`, `MQTT_BROKER_HOST`, `MQTT_PUBLISH_USER`,
   `MQTT_PUBLISH_PASSWORD`, `DEVICE_SERIAL` e `DEVICE_KEY`. As credenciais do broker
   correspondem ao usuario `aquaflow-publisher` e a `MQTT_PUBLISH_PASSWORD` do
   `docker-compose.yml`.
3. Ajuste `FLOW_SENSOR_PIN` e `FLOW_PULSES_PER_LITER` em `include/config.h` conforme o
   sensor usado. A porta do broker (`MQTT_BROKER_PORT`), o QoS e o timeout de PUBACK
   tambem ficam em `include/config.h`.

## Build (Arduino como componente do ESP-IDF)

Este firmware compila com `framework = arduino, espidf`: o Arduino entra como componente
do ESP-IDF, de modo que o `esp-mqtt` e recompilado **do fonte** honrando o
`sdkconfig.defaults`. E isso que habilita o **MQTT 5** (`CONFIG_MQTT_PROTOCOL_5=y`), cujos
simbolos `esp_mqtt5_*` nao existem na biblioteca pre-compilada do core Arduino puro.

> **A primeira compilacao e bem mais demorada**, porque o ESP-IDF e compilado do fonte
> (centenas de arquivos) e o toolchain do IDF 5.x e baixado na primeira vez. As seguintes
> sao incrementais. O layout de build (`CMakeLists.txt` na raiz e em `src/`,
> `sdkconfig.defaults`) e exigido por esse modo; os `sdkconfig.<env>` gerados sao ignorados
> pelo git, mas o `sdkconfig.defaults` e versionado.
> Se um build antigo gerou `sdkconfig.esp32dev` com 2 MB, renomeie esse arquivo local
> para fazer backup e compile para regerar a configuração de 4 MB.

```powershell
cd esp32-esp8266/aquaflow-esp32
pio run                 # compila (primeira vez: baixa o IDF e compila do fonte; demora)
pio run --target upload # grava na placa conectada por USB
pio device monitor      # acompanha o log serial em 115200 bps
```

## Calibracao

### Ensaio na aplicação

1. Suba o AquaFlow e cadastre um medidor dedicado ao ESP32, com intervalo de cinco segundos. Use o serial e a chave desse medidor no firmware.
2. Conecte a placa e o computador à mesma rede. A placa precisa alcançar o broker na porta 1883 e obter o horário por NTP ou, se o NTP falhar, pela interface web na porta 3000 do mesmo computador.
3. Abra **Medidores → Ver detalhes** no medidor cadastrado. Aguarde a primeira publicação para estabelecer a referência do contador, depois passe um volume conhecido pelo sensor.
4. Confira se o horário da última leitura e a vazão mudam na tela, sem recarregar a página. A placa tenta publicar a cada cinco segundos e o detalhe consulta a API a cada cinco segundos.
5. Se a leitura não aparecer, confira Wi-Fi, NTP e PUBACK no monitor serial. Um PUBACK confirma o recebimento pelo broker. Consulte os logs do ingestor para verificar a aceitação pela API.

O valor `FLOW_PULSES_PER_LITER` em `include/config.h` comeca em `450` (nominal do
YF-S201). O fator real varia por sensor, pressao e montagem, entao calibre com uma
medicao fisica antes de confiar no volume.

1. Deixe o firmware rodando e abra o monitor serial (`pio device monitor -b 115200`).
   Cada ciclo de envio imprime, alem de volume e vazao, a **contagem de pulsos
   acumulados** (`... N pulsos acumulados`).
2. Anote os pulsos acumulados exibidos (valor inicial).
3. Faca passar pelo sensor um **volume conhecido** (ex.: encha um recipiente de 10 L).
4. Anote os pulsos acumulados apos a passagem (valor final).
5. Calcule o fator real:

   ```
   FLOW_PULSES_PER_LITER = (pulsos_final - pulsos_inicial) / litros_passados
   ```

   Exemplo: se passaram 10 L e o contador foi de 500 para 5100, o fator e
   `(5100 - 500) / 10 = 460` pulsos por litro.
6. Atualize `FLOW_PULSES_PER_LITER` em `include/config.h`, recompile e grave
   (`pio run --target upload`). Repita com um volume maior para reduzir o erro.

> O contador de pulsos e acumulado desde o boot; um reboot zera a referencia, por
> isso sempre registre o valor inicial no comeco da medicao.

## Limitacoes conhecidas (MVP do firmware)

- O volume acumulado e contado em RAM; um reboot zera o contador local (a API ainda preserva o historico recebido).
- A fila de reenvio e em memoria e de tamanho fixo (`PENDING_QUEUE_SIZE`); reinicios descartam o que estiver pendente. Se a conexão voltar antes do reinício, a placa tenta reenviar o que coube na fila. Um reinício durante a indisponibilidade pode causar lacunas no histórico recebido.
- A publicacao usa MQTT sem TLS (porta 1883), protegida apenas pela rede local. Para
  producao, use TLS e credencial de publicacao por dispositivo, com ACL por topico
  (ver `docs/contrato-mqtt.md`).
- `battery_percent` nao e enviado por falta de sensor de bateria no escopo atual.
