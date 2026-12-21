import React from "react";
import { Toggle } from "@stellar/design-system";
import { Field } from "formik";
import { useDispatch } from "react-redux";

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
