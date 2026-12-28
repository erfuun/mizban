import http from "k6/http";
import { check } from "k6";
import { Counter } from "k6/metrics";

const BASE_URL = (__ENV.BASE_URL || "http://127.0.0.1:8000").replace(/\/+$/, "");
const ORIGIN = (BASE_URL.match(/^https?:\/\/[^/]+/) || [BASE_URL])[0];
const CONCURRENT_VUS = Number(__ENV.CONCURRENT_VUS || 50);

const AUTH_TOKEN = (__ENV.AUTH_TOKEN || __ENV.SESSION_COOKIE || "").trim();
const VENUE_ID = __ENV.VENUE_ID ? Number(__ENV.VENUE_ID) : 0;
const SLOT_ID = __ENV.SLOT_ID ? Number(__ENV.SLOT_ID) : 0;
const TABLE_PIN_ID = Number(__ENV.TABLE_PIN_ID || SLOT_ID || 0);
const SLOT_DATE = (__ENV.SLOT_DATE || "").trim();
const SLOT_START_TIME = (__ENV.SLOT_START_TIME || "").trim();
const CSRF_TOKEN = (__ENV.CSRF_TOKEN || "").trim();

const missing = [];
if (!AUTH_TOKEN) missing.push("AUTH_TOKEN");
if (!VENUE_ID || Number.isNaN(VENUE_ID)) missing.push("VENUE_ID");
if (!TABLE_PIN_ID || Number.isNaN(TABLE_PIN_ID)) missing.push("SLOT_ID / TABLE_PIN_ID");
if (!SLOT_DATE) missing.push("SLOT_DATE (YYYY-MM-DD)");
if (!SLOT_START_TIME) missing.push("SLOT_START_TIME (HH:MM)");
if (missing.length > 0) {
  throw new Error(`Missing required env vars: ${missing.join(", ")}`);
}

const bookingCreated = new Counter("mizban_booking_201");
const bookingConflict = new Counter("mizban_booking_409");
const bookingServerError = new Counter("mizban_booking_5xx");

export const options = {
  scenarios: {
    lock_contention_spike: {
      executor: "per-vu-iterations",
      vus: CONCURRENT_VUS,
      iterations: 1,
      maxDuration: "30s",
    },
  },
  thresholds: {
    checks: ["rate==1"],
    mizban_booking_5xx: ["count==0"],
    mizban_booking_201: ["count==1"],
    mizban_booking_409: [`count==${CONCURRENT_VUS - 1}`],
    http_req_duration: ["p(95)<2000"],
  },
};

export function setup() {
  let csrf = CSRF_TOKEN;
  if (!csrf) {
    const csrfRes = http.get(`${BASE_URL}/api/v1/auth/csrf/`, {
      headers: {
        Cookie: `sessionid=${AUTH_TOKEN}`,
      },
    });
    const cookies = csrfRes.cookies.csrftoken;
    if (cookies && cookies.length > 0) {
      csrf = cookies[0].value;
    }
  }

  if (!csrf) {
    throw new Error("Could not obtain CSRF token; pass CSRF_TOKEN explicitly.");
  }

  return { csrf };
}

export default function (data) {
  const payload = {
    venue_id: VENUE_ID,
    table_pin_id: TABLE_PIN_ID,
    slot_date: SLOT_DATE,
    slot_start_time: SLOT_START_TIME,
  };

  const res = http.post(
    `${BASE_URL}/api/v1/bookings/initiate/`,
    JSON.stringify(payload),
    {
      headers: {
        "Content-Type": "application/json",
        "X-CSRFToken": data.csrf,
        Origin: ORIGIN,
        Referer: `${ORIGIN}/`,
        Cookie: `sessionid=${AUTH_TOKEN}; csrftoken=${data.csrf}`,
      },
    }
  );

  if (res.status === 201) {
    bookingCreated.add(1);
  } else if (res.status === 409) {
    bookingConflict.add(1);
  } else if (res.status >= 500) {
    bookingServerError.add(1);
  }

  check(res, {
    "status is 201 (winner) or 409 (locked/conflict)": (r) =>
      r.status === 201 || r.status === 409,
    "no 5xx server error": (r) => r.status < 500,
  });
}
