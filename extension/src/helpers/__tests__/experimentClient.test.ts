jest.mock("constants/env", () => ({
  AMPLITUDE_EXPERIMENT_DEPLOYMENT_KEY: "test-deployment-key",
}));

jest.mock("@amplitude/experiment-js-client", () => ({
  ExperimentClient: jest.fn(),
  Experiment: {
    initialize: jest.fn(),
    initializeWithAmplitudeAnalytics: jest.fn(),
  },
}));

import { Experiment, ExperimentClient } from "@amplitude/experiment-js-client";
import { getExperimentClient, initExperimentClient } from "../experimentClient";

describe("initExperimentClient", () => {
  it("constructs the client directly, with no analytics integration or default user provider", () => {
    initExperimentClient();

    expect(ExperimentClient).toHaveBeenCalledTimes(1);
    const [key, config] = (ExperimentClient as unknown as jest.Mock).mock
      .calls[0];
    expect(key).toBe("test-deployment-key");
    expect(config).toEqual({ fetchTimeoutMillis: 1500 });
    expect(Experiment.initialize).not.toHaveBeenCalled();
    expect(Experiment.initializeWithAmplitudeAnalytics).not.toHaveBeenCalled();
    expect(getExperimentClient()).toBe(
      (ExperimentClient as unknown as jest.Mock).mock.instances[0],
    );
  });
});
