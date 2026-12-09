# Protocolo de coleta de telemetria real (YF-S201)

Este protocolo orienta novas coletas físicas rotuladas. O treino atual usa uma [série doméstica simulada](../docs/dados-mockados.md), calibrada pelas vazões de quatro corridas de bancada já versionadas. As novas coletas podem apoiar uma avaliação física independente.

Veja também [dados mockados](../docs/dados-mockados.md) e [pipeline](../docs/pipeline.md).

## Como se encaixa

1. Você coleta corridas no balde e registra cada uma em [`rotulos-template.csv`](rotulos-template.csv) — **uma linha por corrida**.
2. O [exportador](../../applications/backend/app/export_training_data.py) cruza cada corrida com as leituras do banco pelo dispositivo e pela janela de tempo e grava um CSV rotulado.
3. O [gerador da série de treino](../build_real_dataset.py) usa os quatro arquivos de bancada e a calibração versionada. O CSV de novas coletas fica separado até a equipe definir seu uso.

## Antes de começar (checklist de hardware)

- Fio do **sinal** (amarelo) numa **coluna isolada** da protoboard. Na configuração com pull-up, verifique se a rotação do sensor produz transições e se o ESP32 conta os pulsos. Um nível fixo durante a rotação pede revisão da ligação.
- Vermelho em 5V (VIN), preto em GND. O sinal **nunca** deve passar de 3,3 V no ESP32.
- **Relógio certo.** Os horários que você anota são locais (America/Sao_Paulo); o dispositivo envia `recorded_at` em UTC (via NTP). O exportador converte, mas só funciona se os dois relógios estiverem corretos.
- O firmware publica a cada 5 s por padrão. Se alterar a cadência, anote o valor e ajuste o intervalo esperado no cadastro do medidor.

## Cenários a coletar

| Cenário | O que fazer no balde | `anomaly_label` |
| --- | --- | --- |
| `normal` | Uso intermitente (abre, usa, fecha) **e** períodos totalmente parados (vazão zero). Varie vazão alta e baixa. | 0 |
| `continuous_flow` | Água correndo de forma **sustentada** por vários minutos (o "vazamento"), em intensidades diferentes. | 1 |
| `night_consumption` | Fluxo sustentado em **várias intensidades**, do fraco ao forte. De madrugada o normal é quase zero, então qualquer fluxo sustentado é suspeito: o fraco cobre gotejamento/baseline anômalo e o forte mostra vazamento noturno. | 1 |
| `missing_reading` (opcional) | Interromper a publicação e registrar a janela. Uma lacuna sem evento fica apenas na planilha de corridas. | 1 (sem dado) |

Registre o cenário acionado pela equipe em cada corrida. Fluxo sustentado pode ter aspecto semelhante em cenários distintos. A regra determinística de consumo noturno usa o horário local. O classificador experimental usa vazão, variação do volume e duração.

## Quantas corridas

Não há número obrigatório. ~50 baterias é só um ponto de partida — pode ser mais ou menos, conforme o tempo disponível e o quanto os dados começam a se repetir. O que importa é cobrir bem cada cenário e variar as intensidades. Proporção sugerida (ajuste à vontade):

- `normal`: a maior fatia (uso intermitente **e** períodos parados/zero; varie vazão alta e baixa, anote em `obs`).
- `continuous_flow`: bastante, variando a intensidade do fluxo.
- `night_consumption`: fluxo sustentado em **várias intensidades**, do fraco (baseline anômalo) ao forte (vazamento noturno).
- `missing_reading`: poucas, opcional.

Cada corrida deve durar o suficiente para gerar **várias leituras** — pelo menos alguns intervalos de amostragem do dispositivo.

## Como preencher a planilha

Arquivo: [`rotulos-template.csv`](rotulos-template.csv). Uma linha por corrida.

| Coluna | Formato | Significado |
| --- | --- | --- |
| `corrida` | inteiro | Número sequencial da bateria de teste (1, 2, 3, …). |
| `device_serial` | texto | Série do ESP32 usado (o `DEVICE_SERIAL` configurado no firmware). |
| `inicio_local` | `AAAA-MM-DD HH:MM` | Início da corrida, horário local (America/Sao_Paulo). Anote ao abrir a água. |
| `fim_local` | `AAAA-MM-DD HH:MM` | Fim da corrida, mesmo formato. Anote ao fechar a água. |
| `cenario` | texto | Um de: `normal`, `continuous_flow`, `night_consumption`, `missing_reading`. |
| `obs` | texto livre | Ex.: "vazão alta", "gotejamento", "torneira meio aberta". |

Exemplo (não copiar para o CSV; o template vai só com o cabeçalho):

| corrida | device_serial | inicio_local | fim_local | cenario | obs |
| --- | --- | --- | --- | --- | --- |
| 1 | AF-ESP32-001 | 2026-11-20 14:02 | 2026-11-20 14:08 | normal | uso curto, vazão média |
| 2 | AF-ESP32-001 | 2026-11-20 14:10 | 2026-11-20 14:20 | continuous_flow | fluxo sustentado forte |
| 3 | AF-ESP32-001 | 2026-11-20 14:22 | 2026-11-20 14:30 | night_consumption | fluxo fraco constante |

## Depois da coleta

Preserve a telemetria bruta. Com a planilha preenchida e as leituras persistidas, use o exportador para produzir um CSV de evidência separado. O exportador só emite linhas existentes no banco. Para usar novas coletas em treino ou avaliação, defina os critérios de qualidade, a política de rótulos e uma partição de teste independente.
