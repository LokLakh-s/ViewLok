// The address a test build's session comes by (lib/testSession.ts): nothing to show, the home instead.
import { Redirect } from 'expo-router';

export default function TestSession() {
  return <Redirect href="/" />;
}
