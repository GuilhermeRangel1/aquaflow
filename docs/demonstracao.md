# Demonstração e execução local

Este guia explica como iniciar o protótipo, observar o que cada processo está fazendo e demonstrar os caminhos principais sem hardware físico. A demonstração usa uma conta local e dados sintéticos; não representa medição real de uma residência.

## 1. Pré-requisitos

- Docker Desktop instalado, aberto e com Docker Compose v2 disponível.
- Memória suficiente para PostgreSQL, frontend, API, treinamento e Airflow. A primeira inicialização pode levar mais tempo porque imagens e artefatos de ML ainda precisam ser preparados.
- Portas locais `3000`, `5000`, `5432`, `8000`, `8080` e `1883` disponíveis. O ESP32 acessa o broker MQTT pela porta `1883` no IP local do computador.

Na raiz do repositório, use os padrões locais do Compose ou copie `.env.example` para `.env` para personalizar a configuração. As credenciais de exemplo são para desenvolvimento local.

## 2. Subir a aplicação

Execute um único comando:

```powershell
docker compose up --build
```

O Compose constrói e inicia os serviços integrados. Na ordem lógica:

1. PostgreSQL fica pronto.
2. O serviço `demo-data` gera a série calibrada com a calibração do treino. A API aplica as migrations e grava esse histórico no PostgreSQL da conta demo.
3. Broker MQTT e consumidor ficam disponíveis; o consumidor encaminha mensagens para a API HTTP.
4. MLflow fica disponível para registrar experimentos.
5. Se não houver artefato treinado, `ml-trainer` analisa e prepara a série calibrada em bancada e compara os modelos. Ele termina normalmente ao concluir.
6. `ml-inference` inicia depois do treinamento e avalia as leituras compatíveis já persistidas e as que chegarem depois.
7. Frontend e Airflow ficam acessíveis localmente. O DAG Airflow não é acionado automaticamente; ele deve ser habilitado e executado pela interface.

Acesse:

- Aplicação: [http://localhost:3000](http://localhost:3000)
- OpenAPI da API: [http://localhost:8000/docs](http://localhost:8000/docs)
- Prontidão da API: [http://localhost:8000/health/ready](http://localhost:8000/health/ready)
- MLflow: [http://localhost:5000](http://localhost:5000)
- Airflow: [http://localhost:8080](http://localhost:8080)

A conta de demonstração padrão é:

```text
E-mail: admin@admin.com
Senha: admin123
Propriedade: Casa da Administração
```

## 3. O que aparece na conta demo

Selecione **Casa da Administração** para abrir o **Medidor principal**. O histórico usa as mesmas vazões e volumes da série de treino, com as datas deslocadas para o período da instalação. A atualização preserva a telemetria dos dispositivos físicos. A limpeza opcional de exemplos legados está desativada no Compose padrão. Para mostrar o ESP32 ao vivo, cadastre um medidor físico separado na propriedade de demonstração com intervalo esperado de 5 segundos.

O histórico do Medidor principal é gerado para a demonstração. Um medidor físico cadastrado separadamente aparece na mesma propriedade com suas próprias leituras. As regras e o worker geram alertas a partir das leituras e janelas avaliadas. As previsões do modelo são experimentais e aparecem separadas dos detectores por regras.

| Tela | O que conferir |
| --- | --- |
| Visão geral | Consumo por período com a parte que passou em períodos com aviso da análise, detalhes do gráfico, volumes sinalizados e estimativa da cobrança de água de Recife. |
| Medidores | Estado da conexão, vazão recente e resultados das últimas leituras. |
| Alertas | Medidor, motivo do aviso e ações de acompanhamento. |
| Telemetria e inferências | Vazão ao vivo, resultado da última análise em linguagem simples, horário do próximo resultado e funcionamento do sistema. |
| Modelos e treinamento | Métricas do modelo e solicitação de retreinamento pela conta administradora. |

## 4. Acompanhar inicialização e treinamento

Para ver o estado dos serviços em outro terminal:

```powershell
docker compose ps -a
```

É esperado que `ml-trainer` mostre estado `Exited (0)` depois de gerar ou reutilizar o artefato. Para acompanhar a primeira execução:

```powershell
docker compose logs -f ml-trainer ml-inference api mqtt-ingestor
```

O dashboard pode indicar que a análise do modelo ainda está indisponível durante o treinamento. Se o trainer falhar, consulte os logs desse serviço. Artefatos e resultados ficam em `data/ml/training-bench-v2/`; os arquivos são locais e ignorados pelo Git. O experimento aparece em MLflow. Mais detalhes sobre perfis, métricas e limitações estão em [Dados e modelos](../ml/README.md).

### Roteiro para a apresentação

1. Acione o DAG de demonstração no Airflow e mostre as etapas de ingestão da base inicial, análise, preparação e treino do candidato. Use o parâmetro `bootstrap_csv` para demonstrar a ingestão de um CSV rotulado em `data/ml/airflow-inbox/`.
2. Abra o experimento `aquaflow-demo-airflow` no MLflow para mostrar a comparação e o candidato selecionado. Abra também `aquaflow-demo-airflow-baseline` para a referência por prevalência e `aquaflow-demo-airflow-tuning` para as tentativas de busca e as métricas por divisão temporal.
3. Selecione no dashboard a propriedade do ESP32. Passe água pelo sensor e confirme a chegada da leitura via MQTT e sua persistência pela API.
4. Mantenha a coleta até fechar uma janela válida de cinco minutos com uma leitura anterior disponível como referência. Consulte `GET /api/v1/properties/{property_id}/ml-inferences` com autenticação e compare os identificadores das leituras com os resultados. Confira a mesma inferência em **Telemetria e inferências** e o resultado simplificado no detalhe do medidor.
5. Apresente a diferença entre o desempenho no teste padrão e no perfil de estresse. Se usar um publicador de teste, identifique essa etapa como simulação.

Os parâmetros e limites atuais estão em [Métricas e parâmetros](metricas-e-parametros.md); os resultados avaliados estão no [Relatório SBC](Projeto_Embarcados_Grupo14.pdf).

O [histórico de validação](validacao-integracao.md) reúne a execução com simulador e o [ensaio com sensor físico](validacao-integracao.md#esp32-físico-24112026).

Para abrir o notebook de exploração e gráficos, configure as dependências em [ml/README.md](../ml/README.md#notebook-de-exploração-e-avaliação-visual). A primeira parte gera e prepara sua própria série calibrada; a seção de avaliação precisa dos artefatos de treinamento acima.

## 5. Demonstrar a ingestão com o ESP32

Cadastre o ESP32 em **Medidores**, copie a chave do dispositivo e configure o firmware conforme o [guia de montagem](../esp32-esp8266/aquaflow-esp32/README.md). Configure o intervalo esperado de **5 segundos**. Acompanhe a leitura em **Telemetria e inferências** ou em **Medidores → Ver detalhes**, que consultam a API automaticamente.

### Modo quiosque (stand)

No modo normal, a análise do ESP32 usa períodos de 5 minutos, e o aviso exige dois períodos seguidos (10 minutos). Para um stand com visitantes, o modo quiosque encurta cada período para 2,5 minutos. Para ligá-lo, acrescente a linha `ML_ANALYSIS_WINDOW_SECONDS=150` ao `.env` e recrie o serviço de análise:

```powershell
docker compose up -d --build ml-inference
```

Para voltar ao modo normal, remova a linha do `.env` e repita o comando.

Cada período de 2,5 minutos é avaliado como um período de 5 minutos **com a mesma água**: o restante do tempo conta como sem vazão. Um uso que começa e termina dentro do período recebe exatamente o resultado do modo normal, qualquer que seja a força da água. O modelo não é retreinado nem alterado. A Telemetria mostra o aviso "Modo demonstração" e a hora do próximo resultado. Medidores com intervalo de 5 minutos ou mais não mudam.

Roteiro de cerca de 7,5 minutos:

| Período (2,5 min) | Ação | Água no período | Resultado esperado |
| --- | --- | --- | --- |
| 1 | Torneira bem aberta por 30 a 60 s | 2 L ou mais | Normal |
| 2 | Fio fraco por 30 a 60 s | 0,3 a 1 L | Possível anomalia |
| 3 | Fio fraco de novo | 0,3 a 1 L | Possível anomalia e aviso em **Alertas** |

Cuidados:

- Comece cada uso logo depois da virada do período e termine antes da próxima. Um uso que atravessa a virada se divide entre dois períodos e pode mudar o resultado.
- Faça um uso por período. No modo normal, dois usos próximos poderiam cair no mesmo período de 5 minutos e ser somados.
- Até cerca de 0,2 L no período, o modelo responde "Normal": o treinamento não teve vazamentos tão pequenos. Entre 0,3 e 1 L, responde "Possível anomalia". Jatos curtos com a torneira aberta (10 a 20 s) também caem nessa faixa.
- Um fluxo contínuo de 0,3 a 0,5 L/min durante o período inteiro dá "Possível anomalia" no quiosque e "Normal" no modo normal. Fora desse caso, os resultados coincidem.

## 6. Executar o DAG do Airflow

Abra [http://localhost:8080](http://localhost:8080), habilite `aquaflow_demo_telemetry_pipeline` e dispare uma execução. A última tarefa treina com as features, rótulos e metadados gerados pelas tarefas anteriores. O candidato e o relatório ficam em `data/ml/airflow/<execução>/training/` e o MLflow registra o experimento. O DAG guarda o candidato para avaliação. O modelo usado pelo painel é gerenciado pelo fluxo de retreinamento da aplicação.

## 7. Retreinar os modelos

Na conta administradora, use **Modelos e treinamento → Treinar novamente**. O serviço prepara a série calibrada, avalia o candidato e atualiza o modelo ativo quando aprovado. Para forçar a geração do artefato inicial pelo terminal:

```powershell
docker compose run --build --rm -e ML_RETRAIN_MODEL=true ml-trainer
docker compose restart ml-inference
```

O worker prefere o candidato apontado por `active-model.json` quando esse arquivo já existe. O comando acima atualiza o artefato inicial; para trocar o candidato ativo, use o botão de retreinamento. Os detalhes da avaliação e do notebook ficam em [Dados e modelos](../ml/README.md).

## 8. Verificar o trajeto MQTT → API → banco

A suíte opcional executa a publicação contra recursos isolados de teste:

```powershell
docker compose -p aquaflow-mqtt-test -f docker-compose.yml -f docker-compose.test.yml --profile test run --build --rm mqtt-e2e
docker compose -p aquaflow-mqtt-test -f docker-compose.yml -f docker-compose.test.yml --profile test down --volumes
```

O segundo comando remove os containers e volumes exclusivos do projeto de teste.

## 9. Encerrar

`Ctrl+C` ou `docker compose down` encerra os serviços e preserva o banco, os dados de ML e os experimentos. `docker compose down --volumes` apaga os volumes nomeados, inclusive banco, estado do broker e estado do Airflow. Os arquivos dentro de `data/` podem permanecer e precisam ser removidos separadamente se você quiser regenerar todos os artefatos locais.

## Limites da demonstração

- O histórico inicial e o treinamento usam a mesma série calibrada.
- O modelo classifica cenários definidos artificialmente; seu resultado não confirma vazamento e não foi validado em telemetria real.
- A tela pode exibir dados insuficientes quando uma leitura não tem predecessor adequado ou o intervalo entre amostras é longo.
- O broker configurado no Compose é local e sem TLS para conexão física remota; não conecte hardware fora dessa rede sem preparar autenticação por dispositivo e transporte seguro.
- Airflow e MLflow são interfaces locais de demonstração, não uma implantação de produção.
