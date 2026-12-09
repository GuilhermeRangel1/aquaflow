# Estado atual do AquaFlow

O AquaFlow é um protótipo acadêmico de monitoramento de água. Para subir o ambiente, siga o [guia de demonstração](demonstracao.md). A [issue #3](https://github.com/GuilhermeRangel1/aquaflow/issues/3) registra a auditoria de 21/11/2026. As evidências posteriores estão no [histórico de validação](validacao-integracao.md).

| Área | O que a aplicação entrega |
| --- | --- |
| Aquisição | API HTTP e ingestão MQTT com validação, idempotência e persistência no PostgreSQL. O firmware ESP32 está implementado com publicação padrão a cada cinco segundos. |
| Demonstração | O Compose carrega uma série calibrada na conta demo e treina o modelo se o artefato inicial estiver ausente. Os quatro CSVs e a calibração estão no Git. A rotina e os rótulos são simulados. |
| Medidores e telemetria | Conexão, vazão e leituras recentes atualizadas automaticamente. A tela de telemetria explica o resultado da análise em linguagem simples, informa quando sai o próximo e mostra o funcionamento do recebimento, da análise e das regras. Os atributos e a versão do modelo ficam em detalhes técnicos recolhidos. |
| Visão geral | Consumo e detalhes expansíveis. Nos detalhes, a visão semanal agrupa os dados por dia e a mensal por semana. Os gráficos de consumo destacam a água dos períodos com aviso da análise de ML. A rosca distingue os volumes dentro do padrão, que vale verificar e sem conclusão. O volume que vale verificar inclui intervalos sinalizados por regras de consumo ou por um aviso válido de ML. A estimativa usa a tarifa residencial de referência de Recife. |
| Alertas | Regras determinísticas funcionam em paralelo com previsões experimentais. Cada aviso identifica o medidor e pode ser reconhecido, resolvido ou marcado como falso positivo. |
| Treinamento | Comparação temporal de modelos e rastreamento no MLflow. O DAG manual do Airflow gera um candidato separado. Na aplicação, o administrador pode solicitar retreinamento da série calibrada e promoção após validação. |

Para telemetria de alta frequência, a inferência exige uma janela válida de cinco minutos. O painel consegue exibir as leituras antes disso. Um volume sinalizado representa água que passou durante um intervalo para verificar, sem comprovar vazamento ou quantificar desperdício.

## Diferenças entre a especificação e o protótipo local

- Na seção 6, o perfil aparece como `/api/v1/me`. A API implementa `GET/PATCH /api/v1/auth/me`. As rotas de membros, reconstrução de agregados, resumo de consumo e payload único de dashboard listadas na especificação ainda não constam no OpenAPI. O painel atual usa consultas separadas, como consumo, classificação de consumo e estado do sistema.
- A seção 7 da especificação descreve HTTPS direto no ESP32. O protótipo usa [MQTT v5 na LAN](contrato-mqtt.md) e entrega as mensagens à mesma API de ingestão HTTP. Uma implantação externa ainda precisa definir e validar o transporte seguro e as credenciais por dispositivo.
- A seção 9.2 descreve um fluxo acima da mediana diurna em pelo menos 0,1 L/min por 15 minutos. O protótipo aplica esse critério apenas ao consumo noturno. A regra de fluxo contínuo usa limiar e duração configuráveis, com padrões de 0,1 L/min e 360 minutos. Alinhar a regra com a especificação exige decisão de produto. Consulte as [regras de monitoramento](metricas-e-parametros.md#regras-de-monitoramento).
- A seção 9.4 descreve ML após o MVP e lista candidatos não supervisionados. O experimento atual usa classificadores supervisionados com rótulos simulados e mantém as regras determinísticas independentes. Consulte o [pipeline de ML](../ml/docs/pipeline.md) para o comportamento implementado.

## Validação e próximos passos

- O trajeto MQTT → API → PostgreSQL → inferência foi exercitado com simulador e com o ESP32 físico. Em 24/11/2026, o sensor acionado por sopro gerou leituras a cada cinco segundos e janelas classificadas como normal e como possível anomalia ([registro](validacao-integracao.md#esp32-físico-24112026)). O ensaio com água, a calibração volumétrica, o ensaio de reconexão e o aviso após duas janelas com o sensor físico continuam pendentes.
- O relatório inclui o inventário e as quantidades informados pela equipe. A lista registra dois resistores para um divisor de tensão, enquanto o esquema versionado mostra ligação direta. A montagem com divisor ainda precisa ser conferida no circuito físico e no esquema.
- O desempenho de ML foi medido em séries simuladas calibradas em bancada. Para inferir desempenho em residências, o modelo precisa de avaliação física independente. Veja a [execução de referência](validacao-integracao.md).
- O Compose é destinado à demonstração local. Antes de qualquer uso em produção, revise segredos, autenticação dos serviços, isolamento de rede e TLS.
