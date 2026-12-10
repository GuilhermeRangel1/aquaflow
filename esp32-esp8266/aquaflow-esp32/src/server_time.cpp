#include "server_time.h"

#include <Arduino.h>
#include <WiFi.h>
#include <sys/time.h>

#include "http_date.h"

namespace {

// Le uma linha do cabecalho (ate '\n'), sem o "\r\n". Falha se o prazo acabar.
bool readHeaderLine(WiFiClient &client, String &line, unsigned long deadline) {
    line = "";
    while (millis() < deadline) {
        while (client.available() > 0) {
            char c = static_cast<char>(client.read());
            if (c == '\n') {
                line.trim();
                return true;
            }
            if (line.length() < 200) {
                line += c;
            }
        }
        if (!client.connected() && client.available() == 0) {
            return false;
        }
        delay(5);
    }
    return false;
}

} // namespace

bool setClockFromServer(const char *host, uint16_t port, unsigned long timeoutMs) {
    const unsigned long deadline = millis() + timeoutMs;
    WiFiClient client;
    if (!client.connect(host, port, static_cast<int32_t>(timeoutMs))) {
        return false;
    }
    // HEAD basta: so precisamos do cabecalho "Date", que todo servidor HTTP envia.
    client.printf("HEAD / HTTP/1.1\r\nHost: %s\r\nConnection: close\r\n\r\n", host);

    String line;
    bool updated = false;
    while (readHeaderLine(client, line, deadline)) {
        if (line.length() == 0) {
            break; // fim do cabecalho
        }
        if (line.length() > 5 && line.substring(0, 5).equalsIgnoreCase("Date:")) {
            String value = line.substring(5);
            value.trim();
            time_t epoch = 0;
            if (parseHttpDate(value.c_str(), epoch)) {
                struct timeval tv = {epoch, 0};
                updated = settimeofday(&tv, nullptr) == 0;
            }
            break;
        }
    }
    client.stop();
    return updated;
}
