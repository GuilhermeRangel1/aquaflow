# Diagrama eletrônico do protótipo

Ligação do sensor de vazão YF-S201 à placa ESP32 DevKit V1 (DOIT, 30 pinos), como no protótipo físico.

![Vista de protoboard: YF-S201 ligado à ESP32](aquaflow-esp32-yfs201_breadboard.png)

![Esquema elétrico: YF-S201 ligado à ESP32](aquaflow-esp32-yfs201_schematic.png)

| Fio do YF-S201 | Função | Caminho | Pino da ESP32 |
| --- | --- | --- | --- |
| Vermelho | Alimentação (VCC) | Direto até a placa | VIN (5 V da USB) |
| Preto | Terra (GND) | Direto até a placa | GND |
| Amarelo | Sinal de pulsos (SIG) | Furo 7E da protoboard; jumper do furo 7C | D27 (GPIO 27) |

Só o sinal passa pela protoboard (meia protoboard de 400 furos). O fio amarelo e o jumper até o D27 ocupam a coluna 7, cujos furos A a E são ligados entre si. Nenhum outro fio ocupa essa coluna: se ela encostar em GND, o pino fica preso em nível baixo e nenhum pulso é contado.

O firmware lê os pulsos no GPIO 27, definido em [`include/config.h`](../esp32-esp8266/aquaflow-esp32/include/config.h), com o pull-up interno da ESP32 ativado em [`src/flow_sensor.cpp`](../esp32-esp8266/aquaflow-esp32/src/flow_sensor.cpp). Não há resistor externo.

## Arquivos

| Arquivo | Conteúdo |
| --- | --- |
| [`aquaflow-esp32-yfs201.fzz`](aquaflow-esp32-yfs201.fzz) | Esboço do Fritzing, com as duas peças da comunidade embutidas. A protoboard é peça padrão do Fritzing. Abre sem importar peças. |
| `aquaflow-esp32-yfs201_breadboard.png` / `.svg` | Vista de protoboard exportada pelo Fritzing. |
| `aquaflow-esp32-yfs201_schematic.png` / `.svg` | Vista de esquema elétrico exportada pelo Fritzing. |

O esboço foi gerado e exportado com o Fritzing CD-548, versão de desenvolvimento gratuita publicada em [fritzing/fritzing-app](https://github.com/fritzing/fritzing-app/releases/tag/CD-548).

O esquema elétrico usa símbolos em vez de fios longos. Símbolos iguais representam a mesma ligação: os dois **5V** ligam o VCC do sensor ao VIN da placa, os dois símbolos de **terra** ligam os GND, e os dois rótulos **SINAL_VAZAO** ligam o SIG do sensor ao GPIO 27. O esquema não mostra a protoboard, porque ela não tem símbolo elétrico.

## Peças da comunidade

O Fritzing não traz o YF-S201 nem a ESP32 DevKit V1. O esboço embute duas peças da comunidade:

- **YF-S201 Water Flow Meter**, de Richard Bruneau, obtida em [ramjipatel041/Fritzing-Modules](https://github.com/ramjipatel041/Fritzing-Modules) (GPL-3.0). O desenho de protoboard original não tinha a camada `breadboard`, e o Fritzing não o exibia. O esboço usa uma cópia com o desenho dentro dessa camada; formas, pinos e textos não mudaram.
- **DOIT Esp32 DevKit v1 (30 pins)**, revisada por Peter (vanepp) no [fórum do Fritzing](https://forum.fritzing.org/t/doit-esp32-devkit-v1/6158) a partir da peça publicada por noiasca.
