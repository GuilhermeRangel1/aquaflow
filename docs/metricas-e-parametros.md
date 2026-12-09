# Métricas e parâmetros do AquaFlow

Este documento reúne os principais valores que afetam a ingestão, o monitoramento, a demonstração e o experimento de ML. Ele ajuda a interpretar os resultados do protótipo; não é uma recomendação de configuração para residências nem uma promessa de desempenho em produção.

Os valores estão classificados como **padrão**, **limite**, **parâmetro do experimento** ou **métrica observada**. Quando um valor for alterado no código, atualize esta tabela e aponte a fonte de verdade indicada na última coluna. Configurações por propriedade ou medidor podem substituir alguns padrões.

## Ingestão e medidores

| Parâmetro | Valor atual | Interpretação | Fonte de verdade |
| --- | --- | --- | --- |
| Fuso horário padrão da propriedade | `America/Sao_Paulo` | Aplica-se quando a propriedade não informa outro fuso válido. | [`applications/backend/app/schemas/resources.py`](../applications/backend/app/schemas/resources.py) |
| Intervalo esperado de leitura de um medidor novo | 300 s (5 min) | Pode ser configurado por medidor entre 5 e 86.400 s. | [`applications/backend/app/schemas/resources.py`](../applications/backend/app/schemas/resources.py) |
| Atraso máximo aceito para uma leitura | 7 dias | Pode ser configurado no dispositivo/propriedade, de 1 a 30 dias. | [`applications/backend/app/core/config.py`](../applications/backend/app/core/config.py), [`applications/backend/app/api/telemetry.py`](../applications/backend/app/api/telemetry.py) |
| Tolerância para relógio adiantado | 300 s (5 min) | Timestamps além dessa tolerância são rejeitados. | [`applications/backend/app/core/config.py`](../applications/backend/app/core/config.py) |
| Leituras por envio em lote | Até 100 | Cada item tem resultado próprio; um item inválido não converte os demais em leitura válida. | [`applications/backend/app/schemas/telemetry.py`](../applications/backend/app/schemas/telemetry.py) |
| Volume acumulado aceito | 0 a 1.000.000.000 L | Limite de validação do contrato HTTP. | [`applications/backend/app/schemas/telemetry.py`](../applications/backend/app/schemas/telemetry.py) |
| Vazão instantânea aceita | 0 a 1.000.000 L/min | Limite de validação do contrato HTTP; não é faixa calibrada de um sensor. | [`applications/backend/app/schemas/telemetry.py`](../applications/backend/app/schemas/telemetry.py) |
| Bateria e sinal | 0–100%; −150–0 dBm | Metadados opcionais de telemetria, não usados como features no classificador atual. | [`applications/backend/app/schemas/telemetry.py`](../applications/backend/app/schemas/telemetry.py), [`ml/train_model.py`](../ml/train_model.py) |

## Regras de monitoramento

| Regra | Valor atual | Como interpretar | Fonte de verdade |
| --- | --- | --- | --- |
| Fluxo contínuo | Padrão de 0,1 L/min por 360 min (6 h) | Limite e duração configuráveis por propriedade. A regra calcula vazão por leituras compatíveis e exige continuidade; lacunas maiores que dois intervalos esperados interrompem a janela. | [`applications/backend/app/schemas/resources.py`](../applications/backend/app/schemas/resources.py), [`applications/backend/app/services/anomaly_detection.py`](../applications/backend/app/services/anomaly_detection.py), [`applications/backend/app/domain/anomalies.py`](../applications/backend/app/domain/anomalies.py) |
| Consumo noturno | 22h–6h; aumento mínimo de 0,1 L/min; 15 min sustentados | Compara a vazão noturna com a mediana diurna válida dos últimos sete dias, no fuso local da propriedade. Requer ao menos seis intervalos diurnos válidos para formar a referência. | [`applications/backend/app/domain/anomalies.py`](../applications/backend/app/domain/anomalies.py), [`applications/backend/app/services/anomaly_detection.py`](../applications/backend/app/services/anomaly_detection.py) |
| Medidor sem comunicação | Mais de 2 intervalos esperados | Para o intervalo padrão de cinco minutos, o alerta começa após mais de dez minutos sem leitura. A verificação periódica roda a cada 60 s e o alerta ativo é resolvido quando o medidor volta a comunicar. | [`applications/backend/app/services/device_monitor.py`](../applications/backend/app/services/device_monitor.py) |

Duas avaliações positivas consecutivas do mesmo medidor e da mesma versão de inferência podem abrir um aviso. O worker procura a avaliação anterior em um intervalo de até a duração da avaliação atual mais um segundo. Uma avaliação anterior normal ou sem classificação impede a formação do par. Quando a inferência é por leitura e usa o contador acumulado, uma pausa pode compor a duração da avaliação. Uma sinalização isolada fica na Telemetria. O reprocessamento de leituras já avaliadas preserva as inferências sem abrir outro aviso.

Em medidores que enviam leituras com intervalo menor que cinco minutos, uma janela continua avaliável quando duas leituras seguidas ficam até 60 s separadas, ou até 1,5 intervalo esperado se esse valor for maior. O delta entre contadores ainda captura o volume da pausa quando as leituras que delimitam a janela têm cobertura suficiente e o contador se mantém válido. Pausas maiores, timestamps duplicados, leituras inválidas e contador que diminui deixam a janela sem avaliação ([`ml/feature_transforms.py`](../ml/feature_transforms.py)). A regra foi ajustada após o ensaio físico de 02/12/2026, quando uma pausa de 15 s da rede descartou uma janela inteira.

No modo quiosque (`ML_ANALYSIS_WINDOW_SECONDS=150`), cada janela tem 2,5 minutos e é apresentada ao modelo como uma janela de 5 minutos com os mesmos litros: a duração recebe os 2,5 minutos que faltam, e a vazão média é recalculada sobre os 5 minutos. Cada inferência registra `analysis_window_seconds` e `observed_elapsed_minutes`, e o aviso usa a duração real para delimitar o episódio. O padrão é 300 s; o valor precisa dividir 300 e ficar entre 60 e 300 s ([`ml/inference_worker.py`](../ml/inference_worker.py), [`ml/feature_transforms.py`](../ml/feature_transforms.py)).


Esses limites são regras de monitoramento configuráveis ou decisões atuais do protótipo. Um alerta indica um comportamento a verificar; não confirma nem localiza fisicamente um vazamento.

## Dados e experimento de ML

| Parâmetro | Valor atual | Uso | Fonte de verdade |
| --- | --- | --- | --- |
| Tarefa e unidade | Classificação binária `normal/anômala`, por janela de 5 min para cadência esperada menor que 5 min, ou por leitura nos demais casos | A primeira leitura, intervalos sem leitura e amostras sem dados necessários não viram previsões normais; são excluídos da preparação ou marcados como não avaliados, conforme o fluxo. | [`ml/prepare_dataset.py`](../ml/prepare_dataset.py), [`ml/train_model.py`](../ml/train_model.py) |
| Alvo | `anomaly_label` | Rótulo criado pelo gerador para identificar os cenários simulados. Não é confirmação de vazamento. | [`ml/generate_mock_data.py`](../ml/generate_mock_data.py) |
| Atributos do modelo de referência | Vazão, variação do volume e duração do intervalo | A preparação também calcula atributos de calendário. O treino de referência usa apenas as três medidas. | [`ml/feature_transforms.py`](../ml/feature_transforms.py), [`ml/train_model.py`](../ml/train_model.py) |
| Série padrão de treinamento | Seed 42; início em 01/09/2026; 16 dias; intervalos de 5 min; `America/Sao_Paulo` | Gera cenários reproduzíveis e registros ausentes. O histórico inicial vem da mesma série calibrada. | [`docker-compose.yml`](../docker-compose.yml), [`ml/generate_mock_data.py`](../ml/generate_mock_data.py) |
| Perfis auxiliares | `shifted`: seed 99, início 01/08/2026; `stress`: seed 241, início 01/11/2026; ambos com 16 dias e 5 min | Séries artificiais com rotinas, ruído e intensidades diferentes. Não são dados de casas ou medidores reais. | [`ml/train_model.py`](../ml/train_model.py), [`ml/generate_mock_data.py`](../ml/generate_mock_data.py) |
| Divisão temporal principal | 8 dias de treino, 4 de validação e 4 de teste | A ordem do tempo é preservada; o bloco de teste fica fora da seleção do modelo. | [`ml/train_model.py`](../ml/train_model.py) |
| Validação cruzada e busca | 3 divisões temporais com separação de 12 amostras; 4 configurações por candidato; seed 42 | Com três classificadores candidatos, a busca padrão faz 36 ajustes de validação cruzada, além dos ajustes finais e da avaliação. | [`ml/train_model.py`](../ml/train_model.py) |
| Candidatos | KNN, Árvore de Decisão e Random Forest; baseline de prevalência como referência | O modelo selecionado pode mudar conforme o código e os dados gerados. A seleção usa average precision na validação temporal e no perfil `shifted`. | [`ml/train_model.py`](../ml/train_model.py) |
| Limiar de classificação | 0,5 | Uma probabilidade igual ou superior a 0,5 é classificada como positiva no pipeline atual. É um limiar técnico do experimento, não uma decisão validada para produção. | [`ml/train_model.py`](../ml/train_model.py), [`ml/inference_worker.py`](../ml/inference_worker.py) |
| Alertas de diagnóstico heurístico | gap treino/CV 0,1; desvio de AP entre folds 0,1; diferença de AP entre perfis 0,15; queda de recall de 0,15; AP no estresse abaixo de 0,7 | São sinais para investigação de instabilidade e mudança de distribuição; não são critérios estatísticos de aprovação ou garantia de ausência de overfitting. | [`ml/train_model.py`](../ml/train_model.py) |
| Intervalo de consulta do worker ML | 5 s por padrão; mínimo efetivo 1 s | O worker consulta o banco por leituras pendentes. Não há Redis nem fila Redis neste protótipo. | [`docker-compose.yml`](../docker-compose.yml), [`ml/inference_worker.py`](../ml/inference_worker.py) |

As métricas de cada execução incluem average precision, precisão, recall, F1, acurácia balanceada e matriz de confusão. Average precision é usada na seleção porque resume a curva precisão-recall; as demais ajudam a entender os tipos de erro no limiar escolhido. Os resultados atuais estão no [guia de dados e modelos](../ml/README.md) e no [relatório SBC](Projeto_Embarcados_Grupo14.pdf).

Os números detalhados de cada execução são gravados em `data/ml/training-bench-v2/metrics.json` e `training_report.md`, e os experimentos ficam no MLflow local. `data/` é ignorada pelo Git; por isso, o relatório versionado registra os resultados da execução de referência, a revisão de código e os hashes usados. Uma nova execução pode produzir valores diferentes. Mesmo com hashes e métricas reproduzíveis, os resultados descrevem somente os cenários simulados.

## Atualização e leitura das métricas do dashboard

| Indicador | Janela ou intervalo | Significado | Fonte de verdade |
| --- | --- | --- | --- |
| Leituras recebidas | Últimas 24 h | Contagem associada à propriedade selecionada. | [`applications/backend/app/api/dashboard_health.py`](../applications/backend/app/api/dashboard_health.py) |
| Contadores MQTT | Desde que o broker iniciou | Contadores do broker compartilhado no Compose; não são contagens isoladas por propriedade. | [`applications/backend/app/api/dashboard_health.py`](../applications/backend/app/api/dashboard_health.py), [`docs/contrato-mqtt.md`](contrato-mqtt.md) |
| Alertas de regras | Últimas 24 h | Alertas criados pelos detectores por regras. | [`applications/backend/app/api/dashboard_health.py`](../applications/backend/app/api/dashboard_health.py) |
| Funcionamento do sistema | A cada 30 s | A tela de telemetria mostra o recebimento por MQTT, a análise automática e as regras. Leituras recebidas, inferências avaliadas e sinalizações de ML são da propriedade nas últimas 24 h. Mensagens recusadas contam todo o sistema desde que o consumidor iniciou. | [`applications/frontend/src/app/dashboard/system-status-card.tsx`](../applications/frontend/src/app/dashboard/system-status-card.tsx), [`applications/backend/app/api/dashboard_health.py`](../applications/backend/app/api/dashboard_health.py) |
| Água com aviso da análise | Período escolhido no gráfico | Litros dentro das janelas cuja previsão positiva integra um aviso de ML aberto, reconhecido ou resolvido. Avisos marcados como falso positivo e previsões isoladas não entram. Avisos por regra não entram. O valor indica água a verificar, sem confirmar vazamento. | [`applications/backend/app/services/consumption_classification.py`](../applications/backend/app/services/consumption_classification.py) |
| Atualização da tela de telemetria | A cada 5 s | A tela consulta a série de vazão e, quando a atualização automática está ativa, os detalhes das leituras. | [telemetry-view.tsx](../applications/frontend/src/app/dashboard/telemetry-view.tsx) |
| Atualização do consumo horário | A cada 5 min | O frontend atualiza a série horária apresentada no dashboard. | [`applications/frontend/src/app/dashboard/page.tsx`](../applications/frontend/src/app/dashboard/page.tsx) |

Os contadores de mensagens do broker são globais ao serviço MQTT local. Eles podem divergir das leituras da propriedade por incluírem mensagens de outros medidores, tentativas rejeitadas ou um período de execução diferente.

## Limites para interpretar resultados

- A conta demo usa a mesma série principal do treino, com datas deslocadas. A série é simulada com vazões calibradas em bancada.
- Métricas de classificação avaliam rótulos artificiais do próprio gerador. Elas não estimam a taxa de detecção de vazamentos reais.
- Perfis `shifted` e `stress` verificam respostas a mudanças construídas pelo simulador; não substituem uma avaliação externa com dados representativos.
- As métricas não demonstram ausência de overfitting nem generalização entre casas, sensores ou rotinas.
- Parâmetros configuráveis por propriedade/medidor podem diferir dos padrões desta tabela; a evidência do alerta deve ser consultada para saber quais valores foram aplicados.
