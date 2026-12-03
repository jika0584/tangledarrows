import { RELEASE_SNOOZE_MS, isNewerVersion, pickNewerRelease, shouldAskAgain } from '../appRelease';

function check(condition: unknown, name: string): void {
  if (!condition) {
    console.log(`  FAIL  ${name}`);
    process.exit(1);
  }
  console.log(`  PASS  ${name}`);
}

check(isNewerVersion('1.1.0', '1.0.0'), '1.1.0 is newer than 1.0.0');
check(isNewerVersion('1.10.0', '1.9.3'), 'versions compare as numbers, not text');
check(!isNewerVersion('1.0.0', '1.0.0'), 'the same version is not newer');
check(!isNewerVersion('1.0.9', '1.1.0'), 'an older version is not newer');
check(!isNewerVersion('beta', '1.0.0'), 'a malformed version is ignored');

const rows = [
  { version: '1.1.0', download_url: 'https://example.com/110.apk', notes: 'Sound' },
  { version: '1.2.0', download_url: 'https://example.com/120.apk', notes: '' },
  { version: '1.3.0', download_url: 'http://example.com/130.apk' },
];
const pick = pickNewerRelease(rows, '1.0.0');
check(pick?.version === '1.2.0', 'the newest https release is offered');
check(pick?.notes === null, 'empty notes become null');
check(pickNewerRelease(rows, '1.2.0') === null, 'nothing is offered when up to date');

const release = { version: '1.2.0', downloadUrl: 'https://example.com/120.apk', notes: null };
check(shouldAskAgain(release, null, 0), 'asks when never dismissed');
check(!shouldAskAgain(release, { version: '1.2.0', at: 0 }, 1000), 'Later snoozes that version');
check(shouldAskAgain(release, { version: '1.2.0', at: 0 }, RELEASE_SNOOZE_MS), 'asks again after the snooze');
check(shouldAskAgain(release, { version: '1.1.0', at: 0 }, 1000), 'a newer version asks again at once');
console.log('\nAll app-release checks passed');
