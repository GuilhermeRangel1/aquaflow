# Firmware ESP32

Esta pasta reúne o contrato e o [firmware do ESP32](aquaflow-esp32/). O [ensaio de integração](../docs/validacao-integracao.md#esp32-físico-24112026) usou um ESP32 e o sensor YF-S201 acionado por sopro. As leituras passaram pelo MQTT, chegaram ao painel e foram avaliadas pelo worker. A calibração volumétrica com água e a recuperação após perda de conexão ainda precisam ser verificadas em bancada.

O [guia de integração](docs/integracao-esp32.md) mostra como provisionar um medidor e verificar o contrato pela API HTTP sem firmware. O [contrato MQTT](../docs/contrato-mqtt.md) descreve a publicação aceita pelo broker local e também demonstra o envio com um publicador de teste. Essas verificações não equivalem a validar uma placa ou sensor físico. Antes de conectar um dispositivo físico ao broker por outra rede, será preciso oferecer acesso de rede com TLS e credenciais individuais, como indicado nesse contrato.

## Responsabilidades do firmware

- Contar os pulsos do sensor por interrupção e estimar volume e vazão com um fator configurável de pulsos por litro.
- Registrar cada amostra com relógio sincronizado, identificador de evento estável e número de série provisionado.
- Manter uma fila local limitada para reenvio quando a rede cair; repetir o mesmo evento sem alterar seu conteúdo.
- Publicar telemetria pelo transporte escolhido, sem incluir chaves no corpo da leitura ou nos logs.

A fila comporta 20 leituras em memória e é perdida quando a placa reinicia. O [contrato de telemetria](../docs/contrato-mqtt.md) define o que a aplicação recebe.
