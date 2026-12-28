import http from "k6/http";
import { check } from "k6";
import { Counter } from "k6/metrics";

const BASE_URL = __ENV.BASE_URL || "http://127.0.0.1:8000";
const CONCURRENT_VUS = Number(__ENV.CONCURRENT_VUS || 50);

const TABLE_PIN_ID = Number(__ENV.TABLE_PIN_ID || 0);
const SLOT_DATE = __ENV.SLOT_DATE || "";
const SLOT_START_TIME = __ENV.SLOT_START_TIME || "";
const VENUE_ID = __ENV.VENUE_ID ? Number(__ENV.VENUE_ID) : null;
const SESSION_COOKIE = __ENV.SESSION_COOKIE || "";
const CSRF_TOKEN = __ENV.CSRF_TOKEN || "";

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
    mizban_booking_5xx: ["count==0"],
    mizban_booking_201: ["count==1"],
    http_req_duration: ["p(95)<2000"],
  },
};

export function setup() {
  if (!TABLE_PIN_ID || !SLOT_DATE || !SLOT_START_TIME || !SESSION_COOKIE) {
    throw new Error(
      "Required env vars missing: TABLE_PIN_ID, SLOT_DATE, SLOT_START_TIME, SESSION_COOKIE"
    );
  }

  let csrf = CSRF_TOKEN;
  if (!csrf) {
    const csrfRes = http.get(`${BASE_URL}/api/v1/auth/csrf/`, {
      headers: {
        Cookie: `sessionid=${SESSION_COOKIE}`,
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
    table_pin_id: TABLE_PIN_ID,
    slot_date: SLOT_DATE,
    slot_start_time: SLOT_START_TIME,
  };
  if (VENUE_ID !== null && !Number.isNaN(VENUE_ID)) {
    payload.venue_id = VENUE_ID;
  }

  const res = http.post(
    `${BASE_URL}/api/v1/bookings/initiate/`,
    JSON.stringify(payload),
    {
      headers: {
        "Content-Type": "application/json",
        "X-CSRFToken": data.csrf,
        Cookie: `sessionid=${SESSION_COOKIE}; csrftoken=${data.csrf}`,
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
