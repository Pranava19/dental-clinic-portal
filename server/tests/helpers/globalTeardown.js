export default async function globalTeardown() {
  // Test files close their own pools in afterAll; dental_test is recreated on next run.
}
