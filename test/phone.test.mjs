// Phone entry: digits in, E.164 stored, formatted out.
import { toE164, cleanNational, fmtPhone, parsePhone, phoneProblem } from '../js/phone.js';
let fail = 0;
const ok = (c, m) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${m}`); if (!c) fail++; };
const save = (cc, typed) => toE164(cc, cleanNational(cc, typed));
ok(save('+1', '9725550100') === '+19725550100', 'US ten digits');
ok(save('+1', '19725550100') === '+19725550100', 'US with a leading 1 typed');
ok(fmtPhone('+19725550100') === '+1 (972) 555-0100', 'US shown formatted');
ok(fmtPhone('+19725550100', { national: true }) === '(972) 555-0100', 'US national form for public messages');
ok(save('+44', '07700900123') === '+447700900123', 'UK trunk 0 dropped');
ok(save('+44', '447700900123') === '+447700900123', 'UK country code typed again is dropped');
ok(fmtPhone('+447700900123') === '+44 7700 900123' && fmtPhone('+442079460000') === '+44 20 7946 0000', 'UK mobile and London');
ok(save('+52', '5512345678') === '+525512345678' && fmtPhone('+525512345678') === '+52 55 1234 5678', 'Mexico');
ok(save('+1', '911') === '911' && fmtPhone('911') === '911', 'service codes kept');
ok(parsePhone('972-555-0100').nat === '9725550100' && parsePhone('+447700900123').cc === '+44', 'old free text and stored numbers read back');
ok(phoneProblem('+1', '97255') !== '' && phoneProblem('+1', '9725550100') === '', 'length check');
console.log(fail ? `${fail} FAILED` : 'ALL PASS');
process.exit(fail ? 1 : 0);
