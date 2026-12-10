#pragma once

#include <time.h>

// Converte o cabecalho HTTP "Date" (RFC 7231, ex.: "Tue, 09 Dec 2026 13:06:24 GMT")
// em segundos desde 1970 (UTC). Devolve false se o texto nao estiver nesse formato.
// Nao depende do Arduino, para poder ser testado no computador.
bool parseHttpDate(const char *text, time_t &epochSeconds);
