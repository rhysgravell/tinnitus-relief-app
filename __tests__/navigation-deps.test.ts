/**
 * A launch check for the navigation dependencies.
 *
 * Up to SDK 55 the app declared `@react-navigation/bottom-tabs` itself, for the props type
 * `components/TabBar.tsx` takes. That was a second copy of a navigation package beside the
 * one expo-router resolved, and when the two drifted apart (#25) the app red-screened on
 * launch with "runtime not ready" — a failure no type check or bundle catches, because the
 * module resolves and compiles and only breaks when it is evaluated.
 *
 * From SDK 56 expo-router carries React Navigation inside itself and refuses outside
 * copies, so there is one copy and nothing to drift. These tests keep it that way, and
 * still evaluate the navigators the way the app does.
 */

/* eslint-disable @typescript-eslint/no-require-imports -- these are deliberately runtime requires: the point is to evaluate the modules the way the app does */
describe('navigation dependencies', () => {
  it('evaluates the tab navigator the tab bar is typed against', () => {
    const { createBottomTabNavigator } = require('expo-router/js-tabs');
    expect(createBottomTabNavigator()).toBeTruthy();
  });

  it('evaluates the stack layout too', () => {
    const { Stack } = require('expo-router');
    expect(Stack).toBeTruthy();
  });

  it('declares no React Navigation package of its own beside expo-router', () => {
    // A second copy is what broke #25. expo-router 56 bundles the one it needs, and
    // expo-doctor fails a project that installs another.
    const { dependencies, devDependencies } = require('../package.json');
    const declared = Object.keys({ ...dependencies, ...devDependencies });
    expect(declared.filter((name) => name.startsWith('@react-navigation/'))).toEqual([]);
  });
});
/* eslint-enable @typescript-eslint/no-require-imports */
