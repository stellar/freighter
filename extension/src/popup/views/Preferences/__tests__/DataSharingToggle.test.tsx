import React from "react";
import { fireEvent, render } from "@testing-library/react";
import { Formik } from "formik";

import { DataSharingToggle } from "popup/views/Preferences/DataSharingToggle";
import {
  DataCollectionGrants,
  PERSONAL_DATA,
  TECHNICAL_DATA,
  removeDataCollection,
  requestDataCollection,
} from "popup/helpers/dataCollectionConsent";

jest.mock("react-redux", () => ({
  useDispatch: () => jest.fn(),
}));
jest.mock("popup/helpers/dataCollectionConsent", () => ({
  ...jest.requireActual("popup/helpers/dataCollectionConsent"),
  readDataCollectionGrants: jest.fn().mockResolvedValue({}),
  requestDataCollection: jest.fn().mockResolvedValue(true),
  removeDataCollection: jest.fn().mockResolvedValue(true),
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
  beforeEach(() => jest.clearAllMocks());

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
