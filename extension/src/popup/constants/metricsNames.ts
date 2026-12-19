// §N refs: wallet-eng-monorepo/design-docs/token-price-graphs/token-price-graphs-design.md

export const METRIC_NAMES = {
  // Domain (action/outcome) event catalog, shared cross-platform.
  //
  // Grammar: `domain.action_past` — a dotted domain prefix followed by a
  // snake_case, past-tense action. Outcomes get their own terminal events
  // (`completed` / `failed` / `rejected` / `blocked` / `submitted`) rather
  // than a single event with a status flag; a `result` property is used only
  // where the attempt itself is the analytical unit (Blockaid scans).
  //
  // A user rejecting a prompt (`*_rejected`) is always kept distinct from a
  // runtime error (`*_failed`). `schema_version` and the rest of the volatile
  // context (network, surface, account fields) are stamped by
  // buildCommonContext — never hand-add them at a call site.

  // -- Payments (direct, non-routed sends) --------------------------------
  paymentRecipientRecentSelected: "payment.recipient_recent_selected",
  paymentMaxAmountSelected: "payment.max_amount_selected",
  paymentFeeBreakdownOpened: "payment.fee_breakdown_opened",
  // UI selection of the send type. `payment_type` distinguishes
  // `payment` vs `path_payment` — it is a selection, not an outcome, so both
  // selections share this one event. Reserved: not currently emitted on either
  // platform (legacy type-selection events were retired without a replacement).
  paymentTypeSelected: "payment.type_selected",
  // Direct (non-routed) payment outcomes. Routed/path payments settle as
  // swaps (see swapCompleted / swapFailed below).
  paymentCompleted: "payment.completed",
  paymentFailed: "payment.failed",
  paymentSimulationFailed: "payment.simulation_failed",

  // -- Swap (first-class; also the home of routed/path-payment outcomes) ---
  // Every swap event carries `source`, where the swap was opened from:
  // "home", "token_details" or "earn" (popup/metrics/swap.ts). The
  // picker events say what opened the picker as `trigger`, and the selection
  // events which list the token came from as `list`.
  swapPickerOpened: "swap.picker_opened",
  swapSourceSelected: "swap.source_selected",
  swapDestinationSelected: "swap.destination_selected",
  swapDirectionToggled: "swap.direction_toggled",
  swapTrustlineAdded: "swap.trustline_added",
  swapXlmReserveInsufficientShown: "swap.xlm_reserve_insufficient_shown",
  swapQuoteExpired: "swap.quote_expired",
  swapCompleted: "swap.completed",
  swapFailed: "swap.failed",

  // -- Earn ----------------------------------------------------------------
  // In funnel order. The stage-to-stage drop-off is read from `screen.viewed`
  // (earn_intro → earn_deposit_select_token → earn_deposit_amount →
  // earn_deposit_review → earn_deposit_processing → earn_deposit_success); the
  // events below carry what a screen name cannot — which asset and pool, which
  // remedy an unfunded user picked, and why an attempt ended. Emitted through
  // popup/metrics/earn.ts, never inline.
  earnTokenSelected: "earn.token_selected",
  // A supported token the account holds none of was tapped; `variant` is the set
  // of remedies the sheet actually offered.
  earnBalanceInsufficientShown: "earn.balance_insufficient_shown",
  // Which remedy was chosen on that sheet: buy | swap | transfer.
  earnFundingActionSelected: "earn.funding_action_selected",
  // The swap inside Earn reports the regular swap events, tagged
  // `source: "earn"` (popup/metrics/swap.ts).
  // A pool's details were opened (the deposit screen's pool details sheet, or
  // a supplied token's screen), and from where.
  earnPoolDetailsOpened: "earn.pool_details_opened",
  // A tap that CHANGED a token position screen's tab. Never emitted for the
  // default tab, and never for a tap on the tab already active — either would
  // inflate the count with no-ops and make "did anyone open Overview?"
  // unanswerable.
  earnPoolDetailsTabSelected: "earn.pool_details_tab_selected",
  // A frozen pool's sheet opened: an entry into Earn turned away, or a
  // position's notice tapped. `pool_status` is the backend status
  // (ADMIN_FROZEN | FROZEN | SETUP); `source` is what opened it.
  earnPoolFrozenInfoOpened: "earn.pool_frozen_info_opened",
  // The Max tap on the amount screen, and only that tap — the 25/50/75
  // shortcuts emit nothing, matching Send, Swap and mobile (RFC #2883, D5).
  // `percent` is always 100; it is kept for payload symmetry with mobile.
  earnMaxAmountSelected: "earn.deposit_max_amount_selected",
  // The deposit cannot cover its own network fee; `reason` separates an account
  // with no spendable XLM from an amount that leaves less than the resource fee.
  earnXlmFeeInsufficientShown: "earn.deposit_xlm_fee_insufficient_shown",
  earnSimulationFailed: "earn.deposit_simulation_failed",
  earnDepositCompleted: "earn.deposit_completed",
  earnDepositFailed: "earn.deposit_failed",
  // The in-flight screen was closed before the submission settled. The deposit
  // itself is not abandoned — it was already submitted — so a completed/failed
  // event for the same attempt normally still follows. Only closing the popup
  // outright loses the outcome.
  earnDepositDismissed: "earn.deposit_processing_dismissed",
  // The withdrawal, opened from a token's position. Its funnel is read from
  // `screen.viewed` as the deposit's is (earn_withdraw_amount →
  // earn_withdraw_review → earn_withdraw_processing → earn_withdraw_success),
  // under mobile's names. Emitted through popup/metrics/earn.ts, never inline.
  earnWithdrawCompleted: "earn.withdraw_completed",
  // `liquidity_failure` tells a refusal the pool's liquidity explains from
  // every other failure.
  earnWithdrawFailed: "earn.withdraw_failed",
  // As the deposit's: the withdrawal goes on, and its outcome still follows.
  earnWithdrawDismissed: "earn.withdraw_processing_dismissed",
  // The Max tap only; `limited` says the pool's liquidity capped it.
  earnWithdrawMaxSelected: "earn.withdraw_max_amount_selected",
  // A sheet explaining why a withdrawal is limited, unavailable or restricted
  // opened; `sheet` is which, `source` where from.
  earnWithdrawLimitedInfoOpened: "earn.withdraw_limited_info_opened",
  // Review opened on a warning: the pool can pay out less than the amount.
  earnWithdrawLiquidityChangedShown: "earn.withdraw_liquidity_changed_shown",
  // A Review tap's simulation failed, whatever the tap then showed.
  earnWithdrawSimulationFailed: "earn.withdraw_simulation_failed",
  // As the deposit's: no spendable XLM, or not enough for the fee.
  earnWithdrawXlmFeeInsufficientShown:
    "earn.withdraw_xlm_fee_insufficient_shown",

  // -- Positions -----------------------------------------------------------
  // The Home tab listing the account's supplied pools. `earn.*` events cover
  // what happens after one of these leads into the deposit flow; the `source`
  // dimension on the deposit outcomes is what joins the two.
  // A pool card on the Positions tab was tapped, opening that pool's position.
  // Distinct from `positions.row_selected`: the supplied-asset row inside it,
  // one level deeper.
  positionPoolSelected: "positions.pool_selected",
  positionRowSelected: "positions.row_selected",
  positionsEmptyCtaSelected: "positions.empty_cta_selected",
  // A deposit or withdrawal in a token position's Activity list was tapped,
  // opening its details sheet.
  positionActivityRowSelected: "positions.activity_row_selected",
  // Inside that details sheet: Transaction details or View on stellar.expert.
  // The deposit flow's own success screen opens the same sheet and does not
  // emit this; it is Activity-only.
  positionActivityDetailsActionSelected:
    "positions.activity_details_action_selected",

  // -- Collectibles --------------------------------------------------------
  collectibleSendCompleted: "collectible_send.completed",
  collectibleSendFailed: "collectible_send.failed",

  // -- Transaction submission ---------------------------------------------
  // dApp sign-and-submit event. RESERVED / never emitted on the extension:
  // the extension dApp API only signs-and-returns (no submit path), and
  // internal broadcasts are covered by payment/swap/collectible_send.completed.
  // Mobile emits it (sign-and-submit); kept here for a shared catalog. Do NOT
  // build a cross-platform transaction.submitted funnel expecting ext data.
  transactionSubmitted: "transaction.submitted",

  // -- Discovery -----------------------------------------------------------
  discoverProtocolOpened: "discover.protocol_opened",
  discoverProtocolDetailsViewed: "discover.protocol_details_viewed",
  discoverProtocolOpenedFromDetails: "discover.protocol_opened_from_details",
  discoverWelcomeModalViewed: "discover.welcome_modal_viewed",

  // Rebrand announcement (existing users only)
  rebrandAnnouncementViewed: "rebrand.announcement_viewed",
  // carries source (continue)
  rebrandAnnouncementDismissed: "rebrand.announcement_dismissed",

  // Ethena launch promo (USDe and sUSDe), named like the mobile app's
  // carries source (launch | banner)
  ethenaLaunchPromoViewed: "ethena_launch.promo_viewed",
  // carries token (USDe | sUSDe)
  ethenaLaunchSwapTapped: "ethena_launch.swap_tapped",
  // carries token (USDe | sUSDe); extension only, mobile has no Transfer
  ethenaLaunchTransferTapped: "ethena_launch.transfer_tapped",
  // carries token (USDe | sUSDe)
  ethenaLaunchReceiveTapped: "ethena_launch.receive_tapped",
  ethenaLaunchLearnMoreTapped: "ethena_launch.learn_more_tapped",
  ethenaLaunchBannerDismissed: "ethena_launch.banner_dismissed",
  // carries preferred_theme, previous_preferred_theme (system | light | dark)
  themeChanged: "theme.changed",

  // -- Token price chart ----------------------------------------------------
  // Fired when the price-history fetch resolves (`has_data` known) — not a
  // screen view; `screen.viewed` (asset_detail) covers that. Props are a
  // frozen cross-platform fixture: snake_case, `range` verbatim, `low_volume`
  // only when true.
  tokenChartLoaded: "token_chart.loaded",
  // Per range shown, unlike `loaded` (per network fetch, ~once per open thanks
  // to warming). Answers "which chart did they look at / was it empty".
  tokenChartViewed: "token_chart.viewed",
  tokenChartRangeChanged: "token_chart.range_changed",
  // Once per inspection (a mouse hover or a touch press) — on its first move
  // beyond the threshold, never per move and never for a tap or a still
  // hover (§7.5, Phase 3).
  tokenChartBrushed: "token_chart.brushed",

  // -- Assets / trustlines -------------------------------------------------
  assetAdded: "asset.added",
  assetRemoved: "asset.removed",
  assetOperationFailed: "asset.operation_failed",
  assetListModified: "asset_list.modified",
  // Add-token prompt response. `decision` = confirm | reject.
  assetAddResponded: "asset_add.responded",
  // Remove-token prompt response. `decision` = confirm | reject.
  assetRemoveResponded: "asset_remove.responded",
  // Trustline removal blocked by chain state; `reason_code` carries which.
  trustlineRemoveFailed: "trustline_remove.failed",
  // Token add/remove initiated through the injected dApp API.
  assetAddApiCompleted: "asset_add_api.completed",
  assetAddApiFailed: "asset_add_api.failed",
  assetAddApiCancelled: "asset_add_api.cancelled",

  // -- Onboarding / account creation --------------------------------------
  onboardingPasswordCreated: "onboarding.password_created",
  onboardingPasswordCreateFailed: "onboarding.password_create_failed",
  onboardingRecoveryPhraseViewed: "onboarding.recovery_phrase_viewed",
  onboardingRecoveryPhraseConfirmed: "onboarding.recovery_phrase_confirmed",
  onboardingRecoveryPhraseConfirmFailed:
    "onboarding.recovery_phrase_confirm_failed",
  // Not emitted on extension: the create-account recovery-phrase screens have
  // no Back affordance to instrument. Mobile emits it; kept for a shared catalog.
  onboardingRecoveryPhraseBackClicked:
    "onboarding.recovery_phrase_back_clicked",
  onboardingCompleted: "onboarding.completed",

  // -- Account recovery / management --------------------------------------
  accountRecoveryCompleted: "account_recovery.completed",
  accountRecoveryFailed: "account_recovery.failed",
  accountCreated: "account.created",
  accountImported: "account.imported",
  accountImportFailed: "account.import_failed",
  // An own account went from a USD value of zero to above zero, on mainnet.
  // Mobile emits the same event.
  accountFunded: "account.funded",
  // The balance information sheet opened from the partial or unknown total.
  // Mobile emits the same event.
  homeTotalInfoOpened: "home.total_info_opened",
  // A Home tab's error panel came on screen. Mobile emits the same event.
  homeTabErrorShown: "home.tab_error_shown",
  accountRenamed: "account.renamed",
  accountPublicKeyCopied: "account.public_key_copied",
  accountStellarExpertOpened: "account.stellar_expert_opened",

  // -- Re-authentication (unlock) -----------------------------------------
  // Not part of the shared cross-platform mapping; named to the same grammar
  // for consistency.
  reauthCompleted: "reauth.completed",
  reauthFailed: "reauth.failed",

  // -- Recovery phrase (backup) -------------------------------------------
  // Not emitted on extension: the mnemonic UI (MnemonicDisplay /
  // DisplayBackupPhrase) has no copy or download affordance to instrument.
  // Mobile emits `copied`; `downloaded` is reserved on both platforms. Kept for
  // a shared catalog. Never attach the phrase itself.
  recoveryPhraseCopied: "recovery_phrase.copied",
  recoveryPhraseDownloaded: "recovery_phrase.downloaded",

  // -- dApp access ---------------------------------------------------------
  dappAccessGranted: "dapp_access.granted",
  dappAccessRejected: "dapp_access.rejected",
  // Not emitted on extension: GrantAccess only opens from an already-unlocked
  // popup, so there is no locked-state auto-decline path. Mobile emits it when a
  // WalletConnect proposal arrives while not authenticated ({ origin,
  // reason_code: "not_authenticated" }). Kept for a shared catalog so a future
  // system-decline never reuses the user-decision dapp_access.rejected.
  dappAccessBlocked: "dapp_access.blocked",

  // -- Signing -------------------------------------------------------------
  signingTransactionApproved: "signing.transaction_approved",
  signingTransactionRejected: "signing.transaction_rejected",
  // Signing threw for a reason the user did not choose. Kept distinct from
  // `rejected`, which is the user declining — in the popup or on a hardware
  // device. Mirrors the message and auth-entry families, which have carried
  // both halves of this split from the start.
  signingTransactionFailed: "signing.transaction_failed",
  signingTransactionBlocked: "signing.transaction_blocked",
  signingAuthEntryApproved: "signing.auth_entry_approved",
  signingAuthEntryRejected: "signing.auth_entry_rejected",
  signingAuthEntryFailed: "signing.auth_entry_failed",
  signingMessageApproved: "signing.message_approved",
  signingMessageRejected: "signing.message_rejected",
  signingMessageFailed: "signing.message_failed",

  // -- History -------------------------------------------------------------
  navTabSelected: "navigation.tab_selected",
  // Retired by the bottom tab bar, which replaced the account header's history
  // button. It is fully derivable from `navigation.tab_selected` where
  // `tab === "history"`, so emitting it too would only double-count. Kept for a
  // shared catalog; any dashboard filtering this name needs repointing.
  historyFullHistoryOpened: "history.full_history_opened",
  historyItemOpened: "history.item_opened",

  // -- On-ramp -------------------------------------------------------------
  onrampCoinbaseOpened: "onramp.coinbase_opened",

  // -- Blockaid (consolidated: one completed + one failed event, keyed by
  //    scan_target = domain | transaction | asset, with a `result`) --------
  blockaidScanCompleted: "blockaid.scan_completed",
  blockaidScanFailed: "blockaid.scan_failed",
  // A user-submitted Blockaid warning report — distinct from a scan (no result).
  blockaidWarningReported: "blockaid.warning_reported",

  appOpened: "app.opened",

  // Canonical, consolidated screen-view event. Screen identity is carried in
  // the `screen_name` property (plus `flow`, `surface`, and `step` where a
  // screen is a sub-step). See helpers/metrics#emitScreenViewed.
  screenViewed: "screen.viewed",
};
