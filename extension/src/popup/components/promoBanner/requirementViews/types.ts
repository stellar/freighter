import React from "react";

import { BannerRequirement } from "@shared/helpers/promoBanner/types";

export interface RequirementStepProps<R extends BannerRequirement> {
  requirement: R;
  // The wallet's step succeeded, and the account now has what was required.
  onResolved: () => void;
  // The user left the step, or it failed and they closed it.
  onCancel: () => void;
  // The step is at a point where closing the sheet would lose track of
  // work that is under way, such as a transaction being submitted. While
  // locked, only the step's own buttons close the sheet.
  onLockChange: (isLocked: boolean) => void;
}

// What one kind of requirement draws in the requirement sheet. Its rules
// are in helpers/promoBanner/requirements.
export interface RequirementViews<R extends BannerRequirement> {
  // A line the wallet adds after the payload's prompt body: facts about
  // the wallet's own step, which a payload neither states nor links to.
  PromptNote?: React.ComponentType<{ requirement: R }>;
  // The wallet's own step that puts the requirement right. The payload
  // only names what is needed: the step builds, shows and signs whatever
  // that takes.
  ResolveStep: React.ComponentType<RequirementStepProps<R>>;
}
