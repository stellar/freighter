import React from "react";
import { fireEvent, render } from "@testing-library/react";
import { Formik } from "formik";

import {
  DataSharingDescription,
  DataSharingToggle,
} from "popup/views/Preferences/DataSharingToggle";
import {
  DataCollectionGrants,
  PERSONAL_DATA,
  TECHNICAL_DATA,
  removeDataCollection,
  requestDataCollection,
} from "popup/helpers/dataCollectionConsent";

vi.mock("react-redux", () => ({
  useDispatch: () => vi.fn(),
}));
vi.mock("popup/helpers/dataCollectionConsent", async () => ({
  ...(await vi.importActual<
    typeof import("popup/helpers/dataCollectionConsent")
  >("popup/helpers/dataCollectionConsent")),
  readDataCollectionGrants: vi.fn().mockResolvedValue({}),
  requestDataCollection: vi.fn().mockResolvedValue(true),
  removeDataCollection: vi.fn().mockResolvedValue(true),
}));

const ALL_TYPES = [TECHNICAL_DATA, ...PERSONAL_DATA];

const renderToggle = (grants: DataCollectionGrants, settingValue = true) =>
  render(
    <Formik
      initialValues={{ isDataSharingAllowedValue: settingValue }}
      onSubmit={() => {}}
    >
      <DataSharingToggle grants={grants} checked={settingValue} />
    </Formik>,
  );

const toggle = (container: HTMLElement) =>
  container.querySelector("#isDataSharingAllowedValue") as HTMLInputElement;

const firefox = (technical: boolean, personal: boolean) => ({
  status: "supported" as const,
  technical,
  personal,
});

describe("DataSharingToggle", () => {
  beforeEach(() => vi.clearAllMocks());

  describe("on Firefox", () => {
    it("shows Firefox's technical grant, not the old setting", () => {
      expect(
        toggle(renderToggle(firefox(false, false), true).container).checked,
      ).toBe(false);
      expect(
        toggle(renderToggle(firefox(true, false), false).container).checked,
      ).toBe(true);
    });

    it("asks Firefox for every data type from the click", () => {
      const { container } = renderToggle(firefox(false, false));
      fireEvent.click(toggle(container));
      // No await before this: Firefox only prompts during the click.
      expect(requestDataCollection).toHaveBeenCalledWith(ALL_TYPES);
    });

    it("revokes every data type when turned off", () => {
      const { container } = renderToggle(firefox(true, true));
      fireEvent.click(toggle(container));
      expect(removeDataCollection).toHaveBeenCalledWith(ALL_TYPES);
    });
  });

  it("shows off, not the old setting, until the grants have been read", () => {
    const { container } = renderToggle(
      { status: "unknown", technical: false, personal: false },
      true,
    );
    expect(toggle(container).checked).toBe(false);
    expect(toggle(container).disabled).toBe(true);
    fireEvent.click(toggle(container));
    expect(requestDataCollection).not.toHaveBeenCalled();
  });

  it("leaves the setting to Formik elsewhere (Chrome)", () => {
    const { container } = renderToggle(
      { status: "unsupported", technical: false, personal: false },
      true,
    );
    expect(toggle(container).checked).toBe(true);
    fireEvent.click(toggle(container));
    expect(requestDataCollection).not.toHaveBeenCalled();
    expect(removeDataCollection).not.toHaveBeenCalled();
  });
});

describe("DataSharingDescription", () => {
  it("doesn't mention public keys or the wallet-linking id on Firefox", () => {
    const { container } = render(
      <DataSharingDescription grants={firefox(true, true)} />,
    );
    expect(container.textContent).toMatch(/transaction amounts/);
    expect(container.textContent).not.toMatch(/public keys|persistent ID/);
  });

  it("keeps the original text elsewhere (Chrome)", () => {
    const { container } = render(
      <DataSharingDescription
        grants={{ status: "unsupported", technical: false, personal: false }}
      />,
    );
    expect(container.textContent).toMatch(
      /public keys, IP address, and a persistent ID/,
    );
  });
});
