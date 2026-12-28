import http from "k6/http";
import { check, group, sleep } from "k6";
import { Trend } from "k6/metrics";

const BASE_URL = (__ENV.BASE_URL || "http://127.0.0.1:8000").replace(/\/+$/, "");
const VENUE_SLUG = __ENV.VENUE_SLUG || "";
const SPACE_ID = __ENV.SPACE_ID || "";
const PEAK_VUS = Number(__ENV.VUS || 50);

const venueListDuration = new Trend("mizban_venue_list_ms", true);
const venueDetailDuration = new Trend("mizban_venue_detail_ms", true);
const panoramaDuration = new Trend("mizban_panorama_ms", true);

export const options = {
  stages: [
    { duration: __ENV.RAMP_UP || "15s", target: PEAK_VUS },
    { duration: __ENV.STEADY || "30s", target: PEAK_VUS },
    { duration: __ENV.RAMP_DOWN || "10s", target: 0 },
  ],
  thresholds: {
    http_req_failed: ["rate<0.01"],
    http_req_duration: ["p(95)<500", "p(99)<1000"],
    mizban_venue_list_ms: ["p(95)<400"],
  },
};

export function setup() {
  let slug = VENUE_SLUG;
  let spaceId = SPACE_ID;

  if (!slug) {
    const res = http.get(`${BASE_URL}/api/v1/venues/`);
    if (res.status === 200) {
      const venues = res.json();
      if (Array.isArray(venues) && venues.length > 0) {
        slug = venues[0].slug || "";
      }
    }
  }

  if (slug && !spaceId) {
    const res = http.get(`${BASE_URL}/api/v1/venues/${slug}/spaces`);
    if (res.status === 200) {
      const spaces = res.json();
      if (Array.isArray(spaces) && spaces.length > 0) {
        spaceId = String(spaces[0].id);
      }
    }
  }

  return { slug, spaceId };
}

export default function (data) {
  group("public_venues_list", () => {
    const res = http.get(`${BASE_URL}/api/v1/venues/`);
    venueListDuration.add(res.timings.duration);
    check(res, {
      "venues list status is 200": (r) => r.status === 200,
    });
  });

  if (data.slug) {
    group("public_venue_detail", () => {
      const res = http.get(`${BASE_URL}/api/v1/venues/${data.slug}`);
      venueDetailDuration.add(res.timings.duration);
      check(res, {
        "venue detail status is 200": (r) => r.status === 200,
      });
    });

    group("public_venue_spaces", () => {
      const res = http.get(`${BASE_URL}/api/v1/venues/${data.slug}/spaces`);
      check(res, {
        "venue spaces status is 200": (r) => r.status === 200,
      });
    });
  }

  if (data.spaceId) {
    group("public_panorama_read", () => {
      const res = http.get(
        `${BASE_URL}/api/v1/panoramas/spaces/${data.spaceId}/panorama`,
        { responseCallback: http.expectedStatuses(200, 404) }
      );
      panoramaDuration.add(res.timings.duration);
      check(res, {
        "panorama status is 200 or 404 (no published panorama)": (r) =>
          r.status === 200 || r.status === 404,
      });
    });
  }

  sleep(0.5);
}
