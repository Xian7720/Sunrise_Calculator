// ========================================
// Configuration
// ========================================

const LATITUDE = 37.691358;
const LONGITUDE = 129.033317;

const SUNRISE_TICK = 22914;

const TICKS_PER_SECOND = 20 / 72;
const MINECRAFT_DAY_TICKS = 24000;

const API_URL = "https://api.sunrise-sunset.org/v2";


// ========================================
// HTML Elements
// ========================================

const currentDateTimeInput =
    document.getElementById("currentDateTime");

const sunriseDateInput =
    document.getElementById("sunriseDate");

const sunriseTimeElement =
    document.getElementById("sunriseTime");

const timeZoneElement =
    document.getElementById("timeZone");

const settingTickElement =
    document.getElementById("settingTick");

const remainingTimeElement =
    document.getElementById("remainingTime");

const nowButton =
    document.getElementById("nowButton");

const nextSunriseButton =
    document.getElementById("nextSunriseButton");

const refreshButton =
    document.getElementById("refreshButton");

const statusElement =
    document.getElementById("status");


// ========================================
// State
// ========================================

let sunriseUnix = null;

let timeZone = "Asia/Seoul";

// True: Use actual current time
// False: Use user-defined current time

let isCurrentTimeLive = true;

// True: User manually selected sunrise date
// False: Automatically selected next sunrise

let isSunriseDateManual = false;

// Prevent outdated API responses from overwriting newer ones

let requestVersion = 0;

let isLoading = false;


// ========================================
// Time Zone Utilities
// ========================================

function getZonedParts(unixMilliseconds, zone) {

    const formatter = new Intl.DateTimeFormat("en-GB", {
        timeZone: zone,

        year: "numeric",
        month: "2-digit",
        day: "2-digit",

        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",

        hourCycle: "h23"
    });

    const parts = formatter.formatToParts(
        new Date(unixMilliseconds)
    );

    return Object.fromEntries(
        parts
            .filter(part => part.type !== "literal")
            .map(part => [part.type, part.value])
    );

}


// Convert Unix time to datetime-local format

function formatDateTimeLocal(unixMilliseconds, zone) {

    const p = getZonedParts(unixMilliseconds, zone);

    return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}`;

}


// Get calendar date in the selected time zone

function getDateInTimeZone(unixSeconds, zone) {

    const p = getZonedParts(unixSeconds * 1000, zone);

    return `${p.year}-${p.month}-${p.day}`;

}


// Convert a calendar date and local time into Unix time
// using the API's time zone.

function localDateTimeToUnix(value, zone) {

    const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(value);

    if (!match) {
        return NaN;
    }

    const [
        ,
        year,
        month,
        day,
        hour,
        minute,
        second = "0"
    ] = match;

    const targetUTC = Date.UTC(
        Number(year),
        Number(month) - 1,
        Number(day),
        Number(hour),
        Number(minute),
        Number(second)
    );

    let guess = targetUTC;

    const formatter = new Intl.DateTimeFormat("en-GB", {
        timeZone: zone,

        year: "numeric",
        month: "2-digit",
        day: "2-digit",

        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",

        hourCycle: "h23"
    });

    // Resolve the time zone offset

    for (let i = 0; i < 4; i++) {

        const parts = formatter.formatToParts(
            new Date(guess)
        );

        const p = Object.fromEntries(
            parts
                .filter(part => part.type !== "literal")
                .map(part => [part.type, part.value])
        );

        const representedUTC = Date.UTC(
            Number(p.year),
            Number(p.month) - 1,
            Number(p.day),
            Number(p.hour),
            Number(p.minute),
            Number(p.second)
        );

        const difference = targetUTC - representedUTC;

        guess += difference;

        if (difference === 0) {
            break;
        }

    }

    return guess / 1000;

}


// ========================================
// API Request
// ========================================

async function fetchSunrise(date) {

    const params = new URLSearchParams({
        lat: LATITUDE,
        lng: LONGITUDE,
        date: date,
        time_format: "unix"
    });

    const response = await fetch(
        `${API_URL}?${params}`
    );

    if (!response.ok) {
        throw new Error(`HTTP Error: ${response.status}`);
    }

    const data = await response.json();

    if (
        data.sunrise === null ||
        data.sunrise === undefined ||
        !Number.isFinite(Number(data.sunrise))
    ) {
        throw new Error("Sunrise information unavailable.");
    }

    data.sunrise = Number(data.sunrise);

    return data;

}


// ========================================
// Time Formatting
// ========================================

function formatTime(unixTime) {

    return new Intl.DateTimeFormat("ko-KR", {
        timeZone: timeZone,

        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",

        hourCycle: "h23"
    }).format(new Date(unixTime * 1000));

}


// ========================================
// Remaining Time
// ========================================

function formatRemainingTime(seconds) {

    if (seconds === 0) {
        return "현재 시각과 해돋이 시각이 같습니다.";
    }

    const absoluteSeconds = Math.floor(
        Math.abs(seconds)
    );

    const hours = Math.floor(
        absoluteSeconds / 3600
    );

    const minutes = Math.floor(
        (absoluteSeconds % 3600) / 60
    );

    const remainingSeconds =
        absoluteSeconds % 60;

    const duration =
        `${hours}시간 ${minutes}분 ${remainingSeconds}초`;

    if (seconds > 0) {
        return `해돋이까지 ${duration} 남음`;
    }

    return `해돋이 시각보다 ${duration} 늦음`;

}


// ========================================
// Minecraft Tick Calculation
// ========================================

function calculateTick(currentUnix) {

    const secondsUntilSunrise =
        sunriseUnix - currentUnix;

    // Original Python calculation

    const rawTick = Math.trunc(
        SUNRISE_TICK -
        secondsUntilSunrise * TICKS_PER_SECOND
    );

    // Normalize to 0 ~ 23999

    const settingTick = (
        (rawTick % MINECRAFT_DAY_TICKS) +
        MINECRAFT_DAY_TICKS
    ) % MINECRAFT_DAY_TICKS;

    return {
        secondsUntilSunrise,
        settingTick
    };

}


// ========================================
// Display Update
// ========================================

function updateDisplay() {

    const nowMilliseconds = Date.now();

    // Update real-time input automatically
    // unless the user has manually edited it.

    if (isCurrentTimeLive) {

        currentDateTimeInput.value =
            formatDateTimeLocal(
                nowMilliseconds,
                timeZone
            );

    }

    if (sunriseUnix === null) {
        return;
    }

    // Convert selected current time to Unix time

    const currentUnix = localDateTimeToUnix(
        currentDateTimeInput.value,
        timeZone
    );

    if (!Number.isFinite(currentUnix)) {
        return;
    }

    const result = calculateTick(currentUnix);

    // Automatically find the next sunrise
    // when using default live time and automatic sunrise date.

    if (
        result.secondsUntilSunrise <= 0 &&
        isCurrentTimeLive &&
        !isSunriseDateManual &&
        !isLoading
    ) {

        loadNextSunrise();

        return;
    }

    // Update Minecraft tick

    settingTickElement.textContent =
        result.settingTick.toLocaleString("ko-KR") +
        " tick";

    // Update remaining time

    remainingTimeElement.textContent =
        formatRemainingTime(
            result.secondsUntilSunrise
        );

}


// ========================================
// Loading State
// ========================================

function setLoading(loading) {

    isLoading = loading;

    refreshButton.disabled = loading;

    nextSunriseButton.disabled = loading;

}


// ========================================
// Load Sunrise For Selected Date
// ========================================

async function loadSunriseForDate(
    date,
    manual = true
) {

    if (!date) {
        return;
    }

    const request = ++requestVersion;

    if (manual) {
        isSunriseDateManual = true;
    }

    setLoading(true);

    statusElement.textContent =
        "해돋이 정보를 불러오는 중...";

    try {

        const data = await fetchSunrise(date);

        // Ignore outdated requests

        if (request !== requestVersion) {
            return;
        }

        sunriseUnix = data.sunrise;

        timeZone = data.tzid || timeZone;

        sunriseDateInput.value = date;

        sunriseTimeElement.textContent =
            formatTime(sunriseUnix);

        timeZoneElement.textContent =
            timeZone;

        updateDisplay();

        statusElement.textContent =
            "해돋이 정보를 불러왔습니다.";

    } catch (error) {

        if (request !== requestVersion) {
            return;
        }

        console.error(error);

        statusElement.textContent =
            `오류: ${error.message}`;

    } finally {

        if (request === requestVersion) {
            setLoading(false);
        }

    }

}


// ========================================
// Find Next Sunrise
// ========================================

async function loadNextSunrise() {

    const request = ++requestVersion;

    setLoading(true);

    statusElement.textContent =
        "다음 해돋이를 검색하는 중...";

    try {

        // Get today's sunrise

        const today = await fetchSunrise("today");

        if (request !== requestVersion) {
            return;
        }

        timeZone = today.tzid || timeZone;

        const now = Date.now() / 1000;

        let data;

        // If today's sunrise is still upcoming

        if (today.sunrise > now) {

            data = today;

        }

        // Otherwise, get tomorrow's sunrise

        else {

            data = await fetchSunrise("tomorrow");

        }

        if (request !== requestVersion) {
            return;
        }

        // Restore automatic sunrise selection

        isSunriseDateManual = false;

        sunriseUnix = data.sunrise;

        timeZone = data.tzid || timeZone;

        // Set the selected sunrise date

        sunriseDateInput.value =
            getDateInTimeZone(
                sunriseUnix,
                timeZone
            );

        sunriseTimeElement.textContent =
            formatTime(sunriseUnix);

        timeZoneElement.textContent =
            timeZone;

        // Restore actual current time if live mode is enabled

        if (isCurrentTimeLive) {

            currentDateTimeInput.value =
                formatDateTimeLocal(
                    Date.now(),
                    timeZone
                );

        }

        updateDisplay();

        statusElement.textContent =
            "다음 해돋이 정보를 불러왔습니다.";

    } catch (error) {

        if (request !== requestVersion) {
            return;
        }

        console.error(error);

        statusElement.textContent =
            `오류: ${error.message}`;

    } finally {

        if (request === requestVersion) {
            setLoading(false);
        }

    }

}


// ========================================
// Event Listeners
// ========================================


// User changes current date/time

currentDateTimeInput.addEventListener(
    "input",
    () => {

        isCurrentTimeLive = false;

        updateDisplay();

        statusElement.textContent =
            "사용자 지정 시간으로 계산 중입니다.";

    }
);


// Restore actual current time

nowButton.addEventListener(
    "click",
    () => {

        isCurrentTimeLive = true;

        updateDisplay();

        statusElement.textContent =
            "실제 현재 시각을 사용합니다.";

    }
);


// User selects a different sunrise date

sunriseDateInput.addEventListener(
    "change",
    () => {

        loadSunriseForDate(
            sunriseDateInput.value,
            true
        );

    }
);


// Find the next upcoming sunrise

nextSunriseButton.addEventListener(
    "click",
    loadNextSunrise
);


// Refresh currently selected sunrise date

refreshButton.addEventListener(
    "click",
    () => {

        loadSunriseForDate(
            sunriseDateInput.value,
            isSunriseDateManual
        );

    }
);


// ========================================
// Initialize
// ========================================

// Load the next upcoming sunrise

loadNextSunrise();

// Update calculation every second
//
setInterval(updateDisplay, 1000);