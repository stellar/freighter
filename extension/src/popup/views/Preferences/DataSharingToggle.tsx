import React from "react";
import { Toggle } from "@stellar/design-system";
import { Field } from "formik";
import { useDispatch } from "react-redux";
import { useTranslation } from "react-i18next";

import { AppDispatch } from "popup/App";
import { setDataCollectionGrants } from "popup/ducks/settings";
import {
  ALL_DATA_TYPES,
  DataCollectionGrants,
  readDataCollectionGrants,
  removeDataCollection,
  requestDataCollection,
} from "popup/helpers/dataCollectionConsent";

/**
 * What data sharing sends. Firefox never gets the wallet-linking id, and its
 * crash reports have wallet addresses redacted, so its text leaves both out.
 */
export const DataSharingDescription = ({
  grants,
}: {
  grants: DataCollectionGrants;
}) => {
  const { t } = useTranslation();
  return (
    <>
      {grants.status === "supported"
        ? t(
            "Help us improve Varial by sharing usage and device data, including your IP address, transaction amounts, and the apps you connect to, with our analytics and crash-reporting providers. You can turn this off at any time. See our Privacy Policy for details.",
          )
        : t(
            "Help us improve Varial by sharing usage, device, and activity data, including your public keys, IP address, and a persistent ID that links your wallet across extension and mobile, with our analytics and crash-reporting providers. You can turn this off at any time. See our Privacy Policy for details.",
          )}
    </>
  );
};

/**
 * The "Usage data sharing" toggle. On Firefox it drives Firefox's own data
 * collection grants, which replace the data-sharing setting there; elsewhere
 * it is the Formik field for that setting.
 */
export const DataSharingToggle = ({
  grants,
  checked,
}: {
  grants: DataCollectionGrants;
  checked: boolean;
}) => {
  const dispatch = useDispatch<AppDispatch>();

  // The stored setting is on for most existing users, so showing it here
  // would claim sharing that Firefox may not have granted.
  if (grants.status === "unknown") {
    return (
      <Toggle
        fieldSize="sm"
        checked={false}
        disabled
        onChange={() => {}}
        id="isDataSharingAllowedValue"
      />
    );
  }

  if (grants.status === "unsupported") {
    return (
      <Toggle
        fieldSize="sm"
        checked={checked}
        customInput={<Field />}
        id="isDataSharingAllowedValue"
      />
    );
  }

  // Not through Formik's auto-save: Firefox only shows its prompt for a
  // request made while handling the click, before anything is awaited.
  const handleChange = () => {
    const change = grants.technical
      ? removeDataCollection(ALL_DATA_TYPES)
      : requestDataCollection(ALL_DATA_TYPES);

    change
      .catch((e) =>
        console.error("Failed to change data collection permissions", e),
      )
      .then(async () => {
        dispatch(setDataCollectionGrants(await readDataCollectionGrants()));
      });
  };

  return (
    <Toggle
      fieldSize="sm"
      checked={grants.technical}
      onChange={handleChange}
      id="isDataSharingAllowedValue"
    />
  );
};
