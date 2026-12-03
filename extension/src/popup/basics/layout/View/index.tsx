import React, { createContext, useContext } from "react";
import { Text } from "@stellar/design-system";
import { useTranslation } from "react-i18next";

import VarialLockup from "popup/assets/logo-varial-lockup.svg?react";
import { BackButton } from "popup/basics/buttons/BackButton";
import { addStyleClasses } from "popup/helpers/addStyleClasses";

import "./styles.scss";

interface ViewContextProps {
  isAppLayout?: boolean;
}

const ViewContext = createContext<ViewContextProps>({ isAppLayout: undefined });

// Header
const ViewHeader: React.FC = ({ ...props }) => {
  const { t } = useTranslation();
  return (
    <header className="View__header" {...props}>
      <ViewInset isInline hasVerticalBorder>
        <div className="View__header__box View__header__box--center full">
          <VarialLockup
            className="View__header__logo"
            role="img"
            aria-label={t("Varial logo")}
          />
        </div>
      </ViewInset>
    </header>
  );
};

// App header
interface ViewAppHeaderProps {
  leftContent?: React.ReactNode;
  rightContent?: React.ReactNode;
  centerContent?: React.ReactNode;
  topContent?: React.ReactNode;
  pageTitle?: React.ReactNode;
  pageSubtitle?: React.ReactNode;
  hasBackButton?: boolean;
  customBackAction?: () => void;
  customBackIcon?: React.ReactNode;
  isAccountHeader?: boolean;
  children?: React.ReactNode;
  /** Forwarded to the back button itself, not this header's own container. */
  backButtonTestId?: string;
  /** Floats over the scrolling content on the Home-style fade, instead of
   * sitting above it in the flow. For the screens that scroll inside their
   * inset (History, Discover, a token's details and positions); Home pins its
   * own with `isAccountHeader`. */
  isFloating?: boolean;
  /** Drops the fade for a solid page color, e.g. under an opaque banner. */
  isSolid?: boolean;
}

const ViewAppHeader: React.FC<ViewAppHeaderProps> = ({
  leftContent,
  rightContent,
  centerContent,
  topContent,
  pageTitle,
  pageSubtitle,
  hasBackButton,
  customBackAction,
  customBackIcon,
  isAccountHeader = false,
  backButtonTestId,
  isFloating = false,
  isSolid = false,
  ...props
}: ViewAppHeaderProps) => (
  <div
    className={`View__header${isAccountHeader ? " View__header--account" : ""}${
      isFloating ? " View__header--floating" : ""
    }${isSolid ? " View__header--solid" : ""}`}
    {...props}
  >
    {topContent && (
      <ViewInset hasVerticalBorder hasNoPadding>
        <div className="View__topContent">{topContent}</div>
      </ViewInset>
    )}
    <ViewInset isInline isAccountHeader={isAccountHeader} hasVerticalBorder>
      {/* Left */}
      <div className="View__header__box View__header__box--left">
        {hasBackButton ? (
          <BackButton
            customBackAction={customBackAction}
            customBackIcon={customBackIcon}
            data-testid={backButtonTestId}
          />
        ) : null}

        {leftContent ?? null}
      </div>

      {/* Center */}
      {centerContent ? (
        <div className="View__header__box View__header__box--center">
          {centerContent}
        </div>
      ) : (
        <div>
          <div className="View__header__box View__header__box--center">
            <Text
              as="h2"
              size="sm"
              weight="medium"
              role="heading"
              aria-level={2}
              data-testid="AppHeaderPageTitle"
            >
              {pageTitle}
            </Text>
          </div>
          {pageSubtitle ? (
            <div
              className="View__header__subtitle"
              data-testid="AppHeaderPageSubtitle"
            >
              {pageSubtitle}
            </div>
          ) : null}
        </div>
      )}

      {/* Right */}
      <div className="View__header__box View__header__box--right">
        {rightContent}
      </div>
    </ViewInset>
  </div>
);

// Content
interface ViewContentProps {
  children: React.ReactNode;
  // TODO: handle other cases: "start", "end"
  alignment?: "center";
  contentFooter?: React.ReactNode;
  hasNoTopPadding?: boolean;
  hasTopInput?: boolean;
  hasNoBottomPadding?: boolean;
  hasNoPadding?: boolean;
}

const ViewContent: React.FC<ViewContentProps> = ({
  children,
  alignment,
  contentFooter,
  hasNoTopPadding,
  hasTopInput,
  hasNoBottomPadding,
  hasNoPadding,
  ...props
}: ViewContentProps) => {
  const { isAppLayout } = useContext(ViewContext);

  return (
    <div className="View__content" {...props}>
      <ViewInset
        alignment={alignment}
        hasVerticalBorder={isAppLayout}
        hasNoTopPadding={hasNoTopPadding}
        hasTopInput={hasTopInput}
        hasNoBottomPadding={hasNoBottomPadding}
        hasScrollShadow
        hasNoPadding={hasNoPadding}
      >
        {children}
      </ViewInset>
      {contentFooter ? (
        <ViewInset
          alignment={alignment}
          hasVerticalBorder={isAppLayout}
          additionalClassName="View__inset__footer"
        >
          {contentFooter}
        </ViewInset>
      ) : null}
    </div>
  );
};

// Footer
interface ViewFooterProps {
  children: React.ReactNode;
  customHeight?: string;
  customGap?: string;
  hasExtraPaddingBottom?: boolean;
  hasTopBorder?: boolean;
  hasNoBottomPadding?: boolean;
  isInline?: boolean;
  allowWrap?: boolean;
  style?: React.CSSProperties;
}

const ViewFooter: React.FC<ViewFooterProps> = ({
  children,
  customHeight,
  customGap,
  hasExtraPaddingBottom,
  hasTopBorder,
  hasNoBottomPadding,
  isInline,
  allowWrap,
  style,
  ...props
}: ViewFooterProps) => {
  const customStyle = {
    ...(customHeight ? { "--View-footer-height": customHeight } : {}),
    ...(hasExtraPaddingBottom
      ? { "--View-footer-padding-bottom": "1.5rem" }
      : {}),

    ...(customGap ? { "--View-footer-gap": customGap } : {}),
  } as React.CSSProperties;

  return (
    <footer
      className={`View__footer ${addStyleClasses([
        allowWrap ? "View__footer--wrap" : "",
      ])}`}
      style={{ ...style, ...customStyle }}
      {...props}
    >
      <ViewInset
        hasVerticalBorder
        hasTopBorder={hasTopBorder}
        isInline={isInline}
        hasNoBottomPadding={hasNoBottomPadding}
      >
        {children}
      </ViewInset>
    </footer>
  );
};

// Inset
interface ViewInsetProps {
  children: React.ReactNode;
  // Using wide layout for onboarding and similar views
  isWide?: boolean;
  // Align items inline
  isInline?: boolean;
  // TODO: handle other cases: "start", "end"
  alignment?: "center";
  hasVerticalBorder?: boolean;
  hasTopBorder?: boolean;
  hasBottomBorder?: boolean;
  additionalClassName?: string;
  hasScrollShadow?: boolean;
  hasNoTopPadding?: boolean;
  hasTopInput?: boolean;
  hasNoBottomPadding?: boolean;
  isAccountHeader?: boolean;
  hasNoPadding?: boolean;
}

export const ViewInset: React.FC<ViewInsetProps> = ({
  children,
  isWide,
  isInline,
  alignment,
  hasVerticalBorder,
  hasTopBorder,
  hasBottomBorder,
  additionalClassName,
  hasScrollShadow,
  hasNoTopPadding,
  hasTopInput,
  hasNoBottomPadding,
  isAccountHeader,
  hasNoPadding,
  ...props
}: ViewInsetProps) => (
  <div
    className={`View__inset ${addStyleClasses([
      isWide ? "View__inset--wide" : "",
      isInline ? "View__inset--inline" : "",
      alignment === "center" ? "View__inset--align-center" : "",
      hasVerticalBorder ? "View__inset--vertical-border" : "",
      hasTopBorder ? "View__inset--top-border" : "",
      hasBottomBorder ? "View__inset--bottom-border" : "",
      hasScrollShadow ? "View__inset--scroll-shadows" : "",
      hasNoTopPadding ? "View__inset--no-top-padding" : "",
      hasTopInput ? "View__inset--top-input" : "",
      hasNoBottomPadding ? "View__inset--no-bottom-padding" : "",
      isAccountHeader ? "View__inset--account-header" : "",
      hasNoPadding ? "View__inset--no-padding" : "",
    ])}${additionalClassName ? ` ${additionalClassName}` : ""}`}
    {...props}
  >
    {children}
  </div>
);

// View
interface ViewComponent {
  Header: React.FC;
  AppHeader: React.FC<ViewAppHeaderProps>;
  Content: React.FC<ViewContentProps>;
  Footer: React.FC<ViewFooterProps>;
  Inset: React.FC<ViewInsetProps>;
}

interface ViewLayoutProps {
  children: React.ReactNode;
  isAppLayout?: boolean;
  isScrollableView?: boolean;
  /** Adds bottom clearance so content is not hidden behind the tab bar. */
  hasTabBar?: boolean;
}

export const View: React.FC<ViewLayoutProps> & ViewComponent = ({
  children,
  // Most views have "app" layout, so defaulting to that
  isAppLayout = true,
  isScrollableView = false,
  hasTabBar = false,
  ...props
}: ViewLayoutProps) => (
  <ViewContext.Provider value={{ isAppLayout }}>
    <div
      className={`View${isScrollableView ? " View--scrollable" : ""}${
        hasTabBar ? " View--has-tab-bar" : ""
      }`}
      id="layout-view"
      {...props}
    >
      {children}
    </div>
  </ViewContext.Provider>
);

View.Header = ViewHeader;
View.AppHeader = ViewAppHeader;
View.Content = ViewContent;
View.Footer = ViewFooter;
View.Inset = ViewInset;
