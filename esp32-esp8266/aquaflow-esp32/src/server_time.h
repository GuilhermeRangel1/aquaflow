#pragma once

#include <stdint.h>
#include <time.h>

// Plano B do relogio: le o cabecalho "Date" de uma resposta HTTP do servidor AquaFlow na
// rede local e acerta o relogio da placa com ele. Usado quando o NTP pela internet falha.
// Devolve true se o relogio foi acertado.
bool setClockFromServer(const char *host, uint16_t port, unsigned long timeoutMs);
