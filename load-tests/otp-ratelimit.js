import http from "k6/http";
import { check } from "k6";
import { Counter } from "k6/metrics";

const BASE_URL = (__ENV.BASE_URL || "http://127.0.0.1:8000").replace(/\/+$/, "");
const ORIGIN = (BASE_URL.match(/^https?:\/\/[^/]+/) || [BASE_URL])[0];
const PHONE = (__ENV.PHONE || "").trim();
const BURST_REQUESTS = Number(__ENV.BURST_REQUESTS || 15);

if (!PHONE) {
  throw new Error(
    "Missing required env var: PHONE (e.g. k6 run -e PHONE=09xxxxxxxxx load-tests/otp-ratelimit.js)"
  );
}

const otpOk = new Counter("mizban_otp_200");
const otpRateLimited = new Counter("mizban_otp_429");
const otpServerError = new Counter("mizban_otp_5xx");

export const options = {
  scenarios: {
    otp_burst: {
      executor: "shared-iterations",
      vus: 5,
      iterations: BURST_REQUESTS,
      maxDuration: "30s",
    },
  },
  thresholds: {
    checks: ["rate==1"],
    mizban_otp_5xx: ["count==0"],
    mizban_otp_429: ["count>=1"],
    http_req_duration: ["p(95)<1500"],
  },
};

export function setup() {
  const res = http.get(`${BASE_URL}/api/v1/auth/csrf/`);
  const cookies = res.cookies.csrftoken;
  if (!cookies || cookies.length === 0) {
    throw new Error("Could not obtain csrftoken cookie from /api/v1/auth/csrf/");
  }
  return { csrf: cookies[0].value };
}

export default function (data) {
  const res = http.post(
    `${BASE_URL}/api/v1/auth/otp/request/`,
    JSON.stringify({ phone: PHONE }),
    {
      headers: {
        "Content-Type": "application/json",
        "X-CSRFToken": data.csrf,
        Origin: ORIGIN,
        Referer: `${ORIGIN}/`,
        Cookie: `csrftoken=${data.csrf}`,
      },
    }
  );

  if (res.status === 200) {
    otpOk.add(1);
  } else if (res.status === 429) {
    otpRateLimited.add(1);
  } else if (res.status >= 500) {
    otpServerError.add(1);
  }

  check(res, {
    "status is 200 or 429": (r) => r.status === 200 || r.status === 429,
    "no 5xx server error": (r) => r.status < 500,
  });
}
