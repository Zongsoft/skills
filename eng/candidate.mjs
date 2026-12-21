import { execFileSync } from 'node:child_process';
import { run, verifyCandidate } from './catalog.mjs';
import { root } from './resources.mjs';

await run('release');
const options = {
	cwd: root, stdio: 'inherit', windowsHide: true,
	env: { ...process.env, ZONGSOFT_SKILLS_CANDIDATE: '1' }
};
for (const args of [['--test', 'tests/*.test.mjs'], ['eng/accept.mjs'], ['eng/install-test.mjs']])
	execFileSync(process.execPath, args, options);
verifyCandidate();
console.log('Candidate verified in artifacts/release');
