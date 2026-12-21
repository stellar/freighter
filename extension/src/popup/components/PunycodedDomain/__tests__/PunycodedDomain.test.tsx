import React from "react";
import { render, screen } from "@testing-library/react";

import { Wrapper } from "popup/__testHelpers__";
import { ROUTES } from "popup/constants/routes";
import { DataCollectionGrants } from "popup/helpers/dataCollectionConsent";
import { PunycodedDomain } from "popup/components/PunycodedDomain";

const renderWith = (dataCollectionGrants: DataCollectionGrants) =>
  render(
    <Wrapper
      routes={[ROUTES.account]}
      state={{ settings: { dataCollectionGrants } }}
    >
      <PunycodedDomain domain="dapp.example" />
    </Wrapper>,
  );

describe("PunycodedDomain favicon", () => {
  it("doesn't send the domain to the favicon service on Firefox without the personal grants", () => {
    renderWith({ status: "supported", technical: true, personal: false });
    expect(screen.queryByAltText("Site favicon")).toBeNull();
    expect(screen.getByText("dapp.example")).toBeDefined();
  });

  it("loads the favicon with the personal grants", () => {
    renderWith({ status: "supported", technical: true, personal: true });
    expect(screen.getByAltText("Site favicon").getAttribute("src")).toContain(
      "domain=dapp.example",
    );
  });

  it("loads the favicon on Chrome", () => {
    renderWith({ status: "unsupported", technical: false, personal: false });
    expect(screen.getByAltText("Site favicon").getAttribute("src")).toContain(
      "domain=dapp.example",
    );
  });
});
