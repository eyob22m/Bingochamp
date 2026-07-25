export class SettingsMissingError extends Error {
  readonly missingKeys: string[];

  constructor(missingKeys: string[]) {
    super(
      missingKeys.length === 1
        ? `Missing required setting: ${missingKeys[0]}`
        : `Missing required settings: ${missingKeys.join(", ")}`
    );
    this.name = "SettingsMissingError";
    this.missingKeys = missingKeys;
  }
}

export class SettingsValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SettingsValidationError";
  }
}
