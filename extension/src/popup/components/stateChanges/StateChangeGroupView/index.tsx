import React from "react";

import { AssetIcons } from "@shared/api/types";
import { IdenticonImg } from "popup/components/identicons/IdenticonImg";

import { StateChangeTokenIcon } from "../StateChangeTokenIcon";
import {
  StateChangeGroup,
  StateChangeRow,
  StateChangeRowLayout,
  StateChangeValue,
} from "../types";

import "./styles.scss";

interface SharedProps {
  networkPassphrase: string;
  icons: AssetIcons;
}

const ValueView = ({
  value,
  networkPassphrase,
  icons,
}: SharedProps & { value: StateChangeValue }) => (
  <div className="StateChangeGroup__Value">
    <div className="StateChangeGroup__Value__Main">
      {value.ownAccountAddress && (
        <div className="StateChangeGroup__Value__Identicon">
          <IdenticonImg publicKey={value.ownAccountAddress} />
        </div>
      )}
      <span
        className={`StateChangeGroup__Value__Text StateChangeGroup__Value__Text--${value.tone}`}
      >
        {value.text}
      </span>
      {value.token && (
        <StateChangeTokenIcon
          token={value.token}
          networkPassphrase={networkPassphrase}
          icons={icons}
          legitimacy={value.legitimacy}
        />
      )}
    </div>
    {!!value.secondary && (
      <span className="StateChangeGroup__Value__Secondary">
        {value.secondary}
      </span>
    )}
  </div>
);

const RowView = ({
  row,
  networkPassphrase,
  icons,
}: SharedProps & { row: StateChangeRow }) => {
  switch (row.layout) {
    case StateChangeRowLayout.VALUES:
      return (
        <div className="StateChangeGroup__Row">
          <span className="StateChangeGroup__Label">{row.label}</span>
          <div className="StateChangeGroup__Values">
            {row.values.map((value, index) => (
              <ValueView
                // The values of a row have no id and never reorder.
                key={index}
                value={value}
                networkPassphrase={networkPassphrase}
                icons={icons}
              />
            ))}
          </div>
        </div>
      );

    case StateChangeRowLayout.STACKED:
      return (
        <div className="StateChangeGroup__Stacked">
          <span className="StateChangeGroup__Label">{row.label}</span>
          <span className="StateChangeGroup__Text">{row.text}</span>
        </div>
      );

    case StateChangeRowLayout.DETAILS:
      return (
        <div className="StateChangeGroup__Details">
          <span className="StateChangeGroup__Label">{row.label}</span>
          <div className="StateChangeGroup__Divider" />
          {row.pairs.map((pair) => (
            <div key={pair.label} className="StateChangeGroup__Row">
              <span className="StateChangeGroup__Label">{pair.label}</span>
              <span className="StateChangeGroup__Text StateChangeGroup__Text--right">
                {pair.text}
              </span>
            </div>
          ))}
        </div>
      );

    default:
      return null;
  }
};

interface StateChangeGroupViewProps extends SharedProps {
  group: StateChangeGroup;
}

/** One group of the state changes section: its rows, separated by dividers. */
export const StateChangeGroupView = ({
  group,
  networkPassphrase,
  icons,
}: StateChangeGroupViewProps) => (
  <div className="StateChangeGroup" data-testid="state-changes-group">
    {group.rows.map((row, index) => (
      // The rows of a group have no id and never reorder.
      <React.Fragment key={index}>
        {index > 0 && <div className="StateChangeGroup__Divider" />}
        <RowView
          row={row}
          networkPassphrase={networkPassphrase}
          icons={icons}
        />
      </React.Fragment>
    ))}
  </div>
);
