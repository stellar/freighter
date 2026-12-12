import React, { useEffect, useState } from "react";
import "./styles.scss";

interface MultiPaneSliderProps {
  panes: React.ReactNode[];
  activeIndex: number;
}

export const MultiPaneSlider = ({
  panes,
  activeIndex,
}: MultiPaneSliderProps) => {
  const [displayedIndex, setDisplayedIndex] = useState(activeIndex);
  const [transitioning, setTransitioning] = useState(false);
  const [direction, setDirection] = useState<"forward" | "backward">("forward");

  useEffect(() => {
    if (activeIndex === displayedIndex) return;

    setDirection(activeIndex > displayedIndex ? "forward" : "backward");
    setTransitioning(true);

    const timeout = setTimeout(() => {
      setDisplayedIndex(activeIndex);
      setTransitioning(false);
    }, 300); // same as animation duration

    return () => clearTimeout(timeout);
  }, [activeIndex, displayedIndex]);

  // When the active index returns to the displayed pane before the slide
  // ends, the effect above clears its timeout and leaves `transitioning` set;
  // sliding a pane onto itself would render it twice, so that's no slide.
  const isSliding = transitioning && activeIndex !== displayedIndex;

  return (
    <div className="multi-pane-slider">
      <div
        className={`multi-pane-slider__container ${isSliding ? "multi-pane-slider__container--transitioning" : ""}`}
      >
        <div
          key={displayedIndex}
          className={`multi-pane-slider__pane ${
            isSliding
              ? direction === "forward"
                ? "slide-out-left"
                : "slide-out-right"
              : ""
          }`}
        >
          {panes[displayedIndex]}
        </div>
        {isSliding && (
          <div
            key={activeIndex}
            className={`multi-pane-slider__pane ${
              direction === "forward" ? "slide-in-right" : "slide-in-left"
            }`}
          >
            {panes[activeIndex]}
          </div>
        )}
      </div>
    </div>
  );
};
