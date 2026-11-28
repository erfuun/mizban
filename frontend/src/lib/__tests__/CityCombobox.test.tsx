// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";

import React, { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { CityCombobox } from "@/components/CityCombobox";
import { IRAN_CITIES, matchesIranCity } from "@/lib/iran-cities";

function ControlledCityCombobox({ initialValue = "" }: { initialValue?: string }) {
  const [city, setCity] = useState(initialValue);
  return (
    <div>
      <label htmlFor="city-input">شهر</label>
      <CityCombobox id="city-input" value={city} onChange={setCity} placeholder="تهران" />
      <output data-testid="selected-city">{city}</output>
    </div>
  );
}

describe("iran-cities dataset and matching", () => {
  it("contains unique city names with non-empty provinces", () => {
    const names = IRAN_CITIES.map((c) => c.name);
    expect(IRAN_CITIES.length).toBeGreaterThan(200);
    expect(new Set(names).size).toBe(names.length);
    for (const city of IRAN_CITIES) {
      expect(city.name.trim()).not.toBe("");
      expect(city.province.trim()).not.toBe("");
    }
  });

  it("matches Arabic/Persian variants, Alef Madda, spacing/ZWNJ, and province names", () => {
    const bandarAbbas = IRAN_CITIES.find((c) => c.name === "بندرعباس")!;
    const shiraz = IRAN_CITIES.find((c) => c.name === "شیراز")!;
    const abadan = IRAN_CITIES.find((c) => c.name === "آبادان")!;
    const kerman = IRAN_CITIES.find((c) => c.name === "کرمان")!;

    expect(matchesIranCity(bandarAbbas, "بندر عباس")).toBe(true);
    expect(matchesIranCity(shiraz, "شيراز")).toBe(true); // Arabic Yeh
    expect(matchesIranCity(abadan, "ابادان")).toBe(true); // Alef without Madda
    expect(matchesIranCity(kerman, "كرمان")).toBe(true); // Arabic Kaf
    expect(matchesIranCity(shiraz, "فارس")).toBe(true); // Province match
    expect(matchesIranCity(shiraz, "نامعتبر")).toBe(false);
  });
});

describe("CityCombobox", () => {
  afterEach(() => {
    cleanup();
  });

  it("opens on click, searches Iran cities, and selects an option", async () => {
    const user = userEvent.setup();
    render(<ControlledCityCombobox />);

    const input = screen.getByLabelText("شهر");
    expect(input).toHaveAttribute("placeholder", "تهران");

    await user.click(input);
    expect(await screen.findByRole("option", { name: /تهران/ })).toBeInTheDocument();

    await user.type(input, "لاهیج");
    const lahidjanOption = await screen.findByRole("option", { name: /لاهیجان/ });
    expect(lahidjanOption).toHaveTextContent("گیلان");
    expect(screen.queryByRole("option", { name: /مشهد/ })).not.toBeInTheDocument();

    await user.click(lahidjanOption);
    expect(screen.getByTestId("selected-city")).toHaveTextContent("لاهیجان");
    expect(input).toHaveValue("لاهیجان");
  });

  it("selects the highlighted match with Enter and allows clearing", async () => {
    const user = userEvent.setup();
    render(<ControlledCityCombobox />);

    const input = screen.getByLabelText("شهر");
    await user.click(input);
    await user.type(input, "شیراز{Enter}");

    expect(screen.getByTestId("selected-city")).toHaveTextContent("شیراز");

    await user.click(screen.getByRole("button", { name: "پاک کردن شهر" }));
    expect(screen.getByTestId("selected-city")).toHaveTextContent("");
    expect(input).toHaveValue("");
  });

  it("shows empty message when no city matches", async () => {
    const user = userEvent.setup();
    render(<ControlledCityCombobox />);

    const input = screen.getByLabelText("شهر");
    await user.type(input, "شهرناموجود");
    expect(await screen.findByText("شهری با این نام پیدا نشد.")).toBeInTheDocument();
  });

  it("preserves a legacy non-listed city value when editing", async () => {
    const onChange = vi.fn();
    render(<CityCombobox id="city-edit" ariaLabel="شهر" value="Tehran" onChange={onChange} />);

    expect(screen.getByLabelText("شهر")).toHaveValue("Tehran");
  });
});
