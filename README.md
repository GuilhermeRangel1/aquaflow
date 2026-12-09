# AquaFlow

**AquaFlow é um protótipo acadêmico de monitoramento do consumo de água.** Ele integra uma aplicação web, uma API, PostgreSQL, ingestão de telemetria por HTTP e MQTT, monitoramento por regras e um experimento de machine learning.

O protótipo pode ser demonstrado com o histórico carregado pelo Compose ou com um ESP32 físico. A demonstração e o treinamento usam uma rotina doméstica simulada com vazões calibradas por medições de bancada. Os rótulos representam cenários simulados. O firmware publica por MQTT e a detecção em uma instalação residencial ainda precisa ser validada.

## Integrantes

| Nome | GitHub |
| --- | --- |
| Caio Almeida Amaral | [@Caio-Almeida-A](https://github.com/Caio-Almeida-A) |
| Celio Pereira Dias Junior | [@CelioJr12](https://github.com/CelioJr12) |
| Ester de Araujo Carvalho Menezes | [@ester-acm](https://github.com/ester-acm) |
| Guilherme Vinícius Rangel Silva | [@GuilhermeRangel1](https://github.com/GuilhermeRangel1) |
| João Vitor Moraes Barbosa | [@Joao-Vitor-Moraes](https://github.com/Joao-Vitor-Moraes) |
| Luana Lima Maynard de Arruda Falcão | [@lua-mf](https://github.com/lua-mf) |

## Navegação rápida

[Google Sites do projeto](https://sites.google.com/cesar.school/projetos6-gp14/in%C3%ADcio)

[Ideação e definição do problema](https://sites.google.com/cesar.school/projetos6-gp14/sr1/defini%C3%A7%C3%A3o-do-problema)

[Protótipo no Figma](https://www.figma.com/design/Qd38nnUgejHw74QV5gCYAb?node-id=2-75) · [Relatório SBC](docs/Projeto_Embarcados_Grupo14.pdf)

| Guia | O que você encontra |
| --- | --- |
| [Como executar](docs/demonstracao.md) | Inicialização com Docker Compose, conta de demonstração e comandos do fluxo principal. |
| [Arquitetura](docs/arquitetura.md) | Serviços, caminhos de dados e decisões da integração. |
| [Estado atual](docs/estado-do-projeto.md) | O que está implementado, o que é experimental e o que falta validar. |
| [Métricas e parâmetros](docs/metricas-e-parametros.md) | Limites, valores padrão e métricas usados no projeto. |
| [Avaliação do dataset calibrado](#resultado-de-referência) | Resultado atual e limites da avaliação. |
| [Relatório SBC](docs/Projeto_Embarcados_Grupo14.pdf) | Protótipo físico, ensaio de integração e avaliação com dados simulados calibrados em bancada. |
| [Glossário](docs/glossary.md) | Termos de telemetria, alertas e avaliação de modelos. |
| [Dados e modelos](ml/README.md) | Série calibrada, pipeline, notebook, treinamento e inferência. |
| [Contrato MQTT](docs/contrato-mqtt.md) | Tópicos, autenticação e payload aceito pelo broker local. |
| [Especificação](especificacao-monitoramento-consumo-agua.md) | Requisitos e contratos de referência do produto e da API. |


## Visão geral

O AquaFlow recebe leituras de medidores, preserva os eventos recebidos, calcula consumo entre amostras compatíveis e mostra a evolução no dashboard. Regras determinísticas identificam comportamentos que merecem verificação. O classificador experimental de ML é avaliado em paralelo e não substitui essas regras.

```mermaid
flowchart LR
    Medidor[Cliente HTTP ou simulador] --> API[API AquaFlow]
    Simulador[Publicador MQTT de teste] --> Broker[Broker MQTT local]
    Broker --> Ingestor[Consumidor MQTT]
    Ingestor --> API
    API --> DB[(PostgreSQL)]
    DB --> Worker[Worker experimental de ML]
    Worker --> DB
    DB --> API
    API --> Frontend[Dashboard web]
```

Esse desenho representa a integração de desenvolvimento local. O detalhe dos serviços, contratos e limites atuais está em [Arquitetura](docs/arquitetura.md).

## O que o protótipo demonstra

- Conta local de Administração com propriedade e histórico da série calibrada.
- Cadastro e acompanhamento de medidores, ingestão HTTP e consulta de leituras.
- Ingestão MQTT encaminhada para a mesma API HTTP de validação e persistência.
- Cálculo de consumo entre leituras compatíveis, mantendo lacunas sem tratá-las como consumo zero.
- Alertas por regras explicáveis, com evidências e ações de reconhecimento, resolução e falso positivo.
- Experimento de classificação binária, execução de inferência integrada e alertas experimentais separados dos alertas por regras.
- Pipeline reprodutível com geração, análise e preparação dos dados, comparação de modelos, registro no MLflow e dashboard.

Essas funções mostram o funcionamento integrado do protótipo. O ensaio físico verificou a chegada das leituras à interface e à inferência. A precisão da medição com água e o desempenho de ML em residências ainda precisam de validação.

## Início rápido

### Requisitos

- Docker Desktop com Docker Compose v2.
- Portas locais `3000`, `5000`, `5432`, `8000` e `8080` disponíveis.
- Porta `1883` disponível para o broker MQTT local.
- Memória suficiente para a aplicação, o Airflow e o treinamento inicial. A geração do modelo pode levar alguns minutos.

Na raiz do repositório, inicie a solução completa com os padrões locais. O arquivo `.env` é opcional.

```powershell
docker compose up --build
```

Na primeira execução, o Compose inicia PostgreSQL, API, dashboard, broker MQTT, consumidor MQTT, Airflow e MLflow. O serviço `demo-data` gera a série calibrada e a API grava o histórico na conta local. Se o modelo ainda não existir, o serviço `ml-trainer` prepara a mesma série, compara os modelos e registra o experimento. O worker `ml-inference` inicia depois do treinamento. Nas próximas execuções, o modelo salvo é reutilizado.

| Serviço | Endereço local |
| --- | --- |
| Dashboard AquaFlow | [http://localhost:3000](http://localhost:3000) |
| API e documentação OpenAPI | [http://localhost:8000/docs](http://localhost:8000/docs) |
| Prontidão da API | [http://localhost:8000/health/ready](http://localhost:8000/health/ready) |
| Experimentos MLflow | [http://localhost:5000](http://localhost:5000) |
| Interface Airflow | [http://localhost:8080](http://localhost:8080) |

O acesso ao Airflow e ao MLflow é local. O ESP32 acessa o broker pela porta `1883` no IP do computador que executa o Compose, na mesma rede. A API, o MLflow e o Airflow ficam no loopback. O Compose publica as portas do dashboard, do PostgreSQL e do MQTT sem restringi-las ao loopback. Use essa configuração de desenvolvimento em uma rede local de confiança.

### Conta local de Administração

```text
E-mail: admin@admin.com
Senha: admin123
Propriedade: Casa da Administração
```

Para trocar a senha da conta demo, copie `.env.example` para `.env` se necessário, defina `DEMO_USER_PASSWORD` e execute `docker compose up -d api`. A API aplica o valor à conta de demonstração local existente. Para definir outro e-mail na primeira configuração, use `DEMO_USER_EMAIL`. Essas credenciais são destinadas ao ambiente de desenvolvimento local.

### O que você verá

Na conta local de Administração, selecione **Casa da Administração** para ver o **Medidor principal**. O Compose carrega esse histórico no PostgreSQL na primeira execução. A série usa vazões calibradas por medições do sensor de bancada, com rotina e datas simuladas. O seed preserva a telemetria física. A remoção de exemplos legados depende da opção explícita `DEMO_CLEANUP_LEGACY` da API, desativada no Compose padrão.

### Demonstrar com o ESP32

1. Em **Medidores**, cadastre um medidor para a placa. Abra **Ver detalhes → Editar medidor** e configure o intervalo esperado de **5 segundos**.
2. Configure o serial, a chave do medidor e o IP do broker seguindo o [guia do firmware](esp32-esp8266/aquaflow-esp32/README.md).
3. Ligue a placa, passe água pelo sensor e acompanhe a próxima publicação em **Telemetria e inferências** ou no detalhe do medidor. A API salva as leituras no PostgreSQL automaticamente.
4. Depois de uma janela completa de **cinco minutos** com dados suficientes, o worker avalia o consumo com o modelo já carregado. Se houver alerta experimental, ele aparece em **Alertas**.

Em **Alertas**, a origem do aviso indica se ele veio de uma regra ou de uma análise experimental. Duas avaliações consecutivas sinalizadas no mesmo medidor podem abrir um aviso experimental. Uma sinalização isolada fica na telemetria. As regras determinísticas continuam ativas. Resultados insuficientes indicam que faltam dados válidos para calcular as features necessárias, e não que o modelo previu comportamento normal. Veja [como executar e demonstrar](docs/demonstracao.md) para os passos de MQTT, Airflow, logs e reinicialização.

## Telemetria, alertas e modelos

- **Telemetria e inferências** mostra a conexão, a vazão ao vivo, o resultado das análises em linguagem simples e o funcionamento do recebimento, da análise e das regras. Os dados técnicos ficam recolhidos. **Medidores** apresenta o histórico e os resultados.
- **Visão geral** mostra nos gráficos de consumo quanta água passou nos períodos com aviso da análise de ML. Também reúne os detalhes expansíveis, os litros sinalizados e a estimativa mensal de água pela tarifa residencial de referência de Recife.
- **Modelos e treinamento** mostra as métricas experimentais. O administrador pode solicitar retreinamento da série calibrada. O Compose também treina quando o artefato está ausente.
- A criação de alertas por regras funciona em paralelo com a inferência. Água registrada num período sinalizado merece verificação; isso não comprova vazamento.

### Resultado de referência

Na execução de referência, o KNN obteve AP **0,994** e recall **97,6%** no teste cronológico. No estresse simulado, a AP foi **0,929** e o recall **91,8%**. Consulte [Dados e modelos](ml/README.md) para reproduzir, [Validação da integração](docs/validacao-integracao.md) para as evidências e [Estado atual](docs/estado-do-projeto.md) para as pendências.

## Configurações locais

As configurações opcionais ficam em `.env`. Use `.env.example` como modelo; mantenha o arquivo `.env` local e não compartilhe credenciais.

| Variável | Uso |
| --- | --- |
| `POSTGRES_PASSWORD` | Senha do banco local. |
| `JWT_SECRET` | Segredo usado para tokens de acesso; gere um valor próprio fora da demonstração local. |
| `DEMO_MODE` | Habilita a preparação da conta demonstrativa no ambiente local. |
| `DEMO_USER_EMAIL`, `DEMO_USER_PASSWORD` | Credenciais da conta demo. |
| `MQTT_PUBLISH_PASSWORD`, `MQTT_INGEST_PASSWORD` | Credenciais locais do publicador e do consumidor MQTT. |
| `ML_POLL_SECONDS` | Intervalo de consulta do worker de inferência, em segundos. |
| `ML_ANALYSIS_WINDOW_SECONDS` | Duração dos períodos de análise de medidores rápidos, como o ESP32. Padrão 300 (5 min); 150 liga o modo quiosque ([demonstração](docs/demonstracao.md#modo-quiosque-stand)). |

Os padrões e os limites configuráveis são para desenvolvimento. Para não expor a instância, mantenha-a no computador local; os serviços não foram preparados como configuração de produção.

## Organização do repositório

```text
applications/backend/          API FastAPI, domínio, persistência, migrations e testes
applications/frontend/         Interface Next.js, React, TypeScript e Recharts
ml/               Dados sintéticos, preparação, modelos, inferência e notebook
esp32-esp8266/         Firmware ESP32, guia de montagem e contrato de telemetria
docs/             Arquitetura, parâmetros, estado, demonstração e contratos
infrastructure/   Configuração local do broker MQTT
docker-compose.yml
```

### Caminhos da entrega de Sistemas Embarcados

- [Relatório do Grupo 14](docs/Projeto_Embarcados_Grupo14.pdf)
- [Aplicações](applications/), com API e dashboard
- [Firmware ESP32 e instruções](esp32-esp8266/)
- [Esquema eletrônico e arquivo Fritzing](schematics/)

### Caminhos da entrega de Aprendizado de Máquina

A estrutura sugerida na disciplina corresponde aos seguintes caminhos no AquaFlow.

| Componente | Onde encontrar |
| --- | --- |
| Dados de bancada e calibração | [Dados](data/dados_reais/) e [manifesto de calibração](ml/collection/bench-calibration-v1.json) |
| Notebook, visualizações e interpretação | [Notebook do ciclo de ML](ml/notebooks/01_ciclo_completo_de_ml_aquaflow.ipynb) |
| Preparação, treinamento e dependências | [Pipeline de ML](ml/) e [guia de execução](ml/README.md) |
| Firmware e MQTT | [Firmware ESP32](esp32-esp8266/aquaflow-esp32/) e [configuração do broker](infrastructure/mqtt/) |
| Orquestração | [DAG do Airflow](ml/airflow/dags/aquaflow_demo_pipeline.py) |
| API de inferência e dashboard | [API](applications/backend/app/api/ml_inferences.py) e [dashboard](applications/frontend/src/app/dashboard/) |
| Compose e MLflow | [Docker Compose](docker-compose.yml). O MLflow grava as execuções em `data/ml/mlflow-server/` ao rodar o ambiente local. |
| Relatório | [PDF SBC](docs/Projeto_Embarcados_Grupo14.pdf) |

## Desenvolvimento e verificações

O modo recomendado para executar a solução integrada é Docker Compose. Para desenvolvimento local, veja as dependências em `applications/backend/pyproject.toml` e `applications/frontend/package.json` e disponibilize um PostgreSQL compatível.

Para verificar a API:

```powershell
cd applications/backend
python -m pip install -e ".[dev]"
python -m pytest -q
ruff check app tests migrations
mypy app
```

Para verificar o frontend:

```powershell
cd applications/frontend
npm ci
npm run lint
npm run typecheck
npm test
npm run build
```

Para executar a suíte HTTP com PostgreSQL isolado pelo Compose:

```powershell
docker compose -f docker-compose.yml -f docker-compose.test.yml --profile test run --build --rm tests
```

Para o ambiente do notebook e os comandos completos do pipeline, consulte [Dados e modelos](ml/README.md). As verificações e as métricas de referência devem sempre ser interpretadas conforme seus dados e limitações.

Para recompilar o relatório SBC com Tectonic, execute na raiz:

```powershell
Set-Location reports
tectonic aquaflow-sbc.tex
if ($LASTEXITCODE -eq 0) { Move-Item -LiteralPath aquaflow-sbc.pdf -Destination ../docs/Projeto_Embarcados_Grupo14.pdf -Force }
```

O fonte usa o template e a bibliografia versionados em `reports/`. O PDF gerado fica em `docs/Projeto_Embarcados_Grupo14.pdf`.

## Limites e próximos passos

- O firmware ESP32 publica por MQTT. Confira a calibração do sensor e a conexão da placa na rede usada na apresentação.
- A ingestão MQTT foi exercitada com um publicador de teste e com o ESP32 físico na rede local. O ensaio físico usou sopro no sensor: falta calibrar o volume com água, e não há TLS para um dispositivo externo.
- O histórico da demonstração e o treino partem da mesma série calibrada. A demonstração desloca as datas para perto do dia de instalação e preserva as lacunas e as medições da série.
- As métricas de desempenho do classificador vêm de cenários simulados. Dados reais precisarão de coleta, verificação de qualidade, decisão de rotulagem e teste temporal independente.
- Airflow, MLflow, credenciais e serviços do Compose são configurados para apresentação local, não para produção.

Veja [Estado atual do projeto](docs/estado-do-projeto.md) para as limitações e o [guia do firmware ESP32](esp32-esp8266/aquaflow-esp32/README.md) para montagem e configuração.
