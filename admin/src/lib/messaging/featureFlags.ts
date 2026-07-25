/** Frontend feature flags — flip `backend` when API is ready. */
export const MESSAGING_FEATURES = {
  automations: {
    ui: true,
    backend: false,
    label: "Automations",
    description: "Workflow engine runs in preview mode until backend is connected.",
  },
  playerJourney: {
    ui: true,
    backend: false,
    label: "Player Journey",
    description: "Journey metrics use sample data until analytics API is connected.",
  },
  abTesting: {
    ui: true,
    backend: false,
    label: "A/B Testing",
    description: "Test metrics are simulated until experiment API is connected.",
  },
} as const;

export type MessagingFeatureKey = keyof typeof MESSAGING_FEATURES;

export function isFeatureUiEnabled(key: MessagingFeatureKey): boolean {
  return MESSAGING_FEATURES[key].ui;
}

export function isFeatureBackendEnabled(key: MessagingFeatureKey): boolean {
  return MESSAGING_FEATURES[key].backend;
}
