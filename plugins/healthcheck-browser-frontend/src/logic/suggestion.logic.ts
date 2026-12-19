import { describeLocator, type Locator } from "@checkstack/healthcheck-browser-common";
import type { SuggestedLocator } from "./browser-run.logic";

/** A suggested locator as a sentence ("button 'Log in'"). */
export function candidateText({ suggestion }: { suggestion: SuggestedLocator }): string {
  const locator: Locator = {};
  if (suggestion.role) {
    locator.role = suggestion.role;
    if (suggestion.name) locator.name = suggestion.name;
  } else if (suggestion.label) locator.label = suggestion.label;
  else if (suggestion.testId) locator.testId = suggestion.testId;
  else if (suggestion.placeholder) locator.placeholder = suggestion.placeholder;
  else if (suggestion.text) locator.text = suggestion.text;
  else if (suggestion.css) locator.css = suggestion.css;
  else return "an element";
  return describeLocator({ locator });
}

/**
 * Suggestions as step locators. The runtime sends only the fields a locator
 * has, but its type is looser than the model's (no `xpath`, no narrowing), so
 * keep exactly the fields the model knows.
 */
export function toLocator({ suggestion }: { suggestion: SuggestedLocator }): Locator | undefined {
  const locator: Locator = {};
  if (suggestion.role) {
    locator.role = suggestion.role;
    if (suggestion.name) locator.name = suggestion.name;
  } else if (suggestion.label) locator.label = suggestion.label;
  else if (suggestion.testId) locator.testId = suggestion.testId;
  else if (suggestion.placeholder) locator.placeholder = suggestion.placeholder;
  else if (suggestion.text) locator.text = suggestion.text;
  else if (suggestion.css) locator.css = suggestion.css;
  else return undefined;
  if (suggestion.exact === true && (locator.role || locator.label || locator.text || locator.placeholder)) {
    locator.exact = true;
  }
  return locator;
}
