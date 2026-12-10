#include "http_date.h"

#include <stdio.h>
#include <string.h>

namespace {

// Dias desde 1970-01-01 para uma data do calendario gregoriano (algoritmo de H. Hinnant).
long daysFromCivil(int year, unsigned month, unsigned day) {
    year -= month <= 2;
    const long era = (year >= 0 ? year : year - 399) / 400;
    const unsigned yearOfEra = static_cast<unsigned>(year - era * 400);
    const unsigned dayOfYear = (153 * (month + (month > 2 ? -3 : 9)) + 2) / 5 + day - 1;
    const unsigned dayOfEra = yearOfEra * 365 + yearOfEra / 4 - yearOfEra / 100 + dayOfYear;
    return era * 146097 + static_cast<long>(dayOfEra) - 719468;
}

} // namespace

bool parseHttpDate(const char *text, time_t &epochSeconds) {
    static const char *const kMonths[] = {"Jan", "Feb", "Mar", "Apr", "May", "Jun",
                                          "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"};
    if (text == nullptr) {
        return false;
    }
    int day = 0;
    int year = 0;
    int hour = 0;
    int minute = 0;
    int second = 0;
    char monthName[4] = {0};
    char zone[4] = {0};
    if (sscanf(text, "%*3s, %2d %3s %4d %2d:%2d:%2d %3s", &day, monthName, &year, &hour,
               &minute, &second, zone) != 7) {
        return false;
    }
    if (strcmp(zone, "GMT") != 0) {
        return false;
    }
    int month = 0;
    for (int i = 0; i < 12; ++i) {
        if (strcmp(monthName, kMonths[i]) == 0) {
            month = i + 1;
            break;
        }
    }
    if (month == 0 || day < 1 || day > 31 || year < 2024 || hour > 23 || minute > 59 ||
        second > 60) {
        return false;
    }
    const long days = daysFromCivil(year, static_cast<unsigned>(month), static_cast<unsigned>(day));
    epochSeconds = static_cast<time_t>(days) * 86400 + hour * 3600 + minute * 60 + second;
    return true;
}
