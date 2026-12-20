// team-review.js — חוות דעת למנהל על הקבוצות שנוצרו: מה האופי של כל קבוצה, ומה כדאי לתקן.
// TeamReview.analyze(teams, opts) מקבל את מערכי השחקנים ומחזיר לכל קבוצה { character, notes: [{ type, level, title, text }] }.
// לוגיקה בלבד, בלי DOM: הציור נמצא ב-index.html (renderTeamReviews). לא משנה את הקבוצות ולא כותב לשרת.
// ההשוואה היא תמיד מול שאר השחקנים והקבוצות של אותו ערב, ולא מול ציון קבוע: בקבוצה שמדרגת גבוה, 7 הוא ציון ממוצע.
(function () {
    'use strict';

    // ===== ספים (מקום אחד לכוונון). פער = ממוצע הקבוצה פחות ממוצע שאר הקבוצות =====
    const T = {
        tendency: 1,        // מאיזה הפרש בין התקפה להגנה שחקן נחשב התקפי או הגנתי
        shapeShare: 0.6,    // איזה חלק מהקבוצה מאותו סוג הופך אותה לחד-צדדית
        standout: 0.5,      // כמה סטיות תקן מעל הממוצע כדי להיחשב בולט (מוסר, חלוץ, בלם)
        power: 0.5,         // פער בכוח הכללי
        powerHigh: 0.9,
        line: 0.7,          // פער בהתקפה / בהגנה
        pas: 0.7,           // פער במסירות
        phys: 0.9,          // פער במהירות / בכושר
        oneMan: 2.6,        // כמה השחקן הטוב מעל שאר הקבוצה שלו
        maxNotes: 3         // כמה הערות מוצגות לקבוצה (החמורות קודם)
    };
    const STATS = ['atk', 'def', 'sta', 'pac', 'pas'];
    // מדדים מותאמים שמעידים על ניהול משחק, לפי השם שהמנהל נתן להם
    const BRAIN_RE = /ראיי?ת|קריאת|אינטליג|חוכמ|חכמ|הבנ|ניהול|מנהיג|הובל/;

    const avg = a => a.length ? a.reduce((s, v) => s + v, 0) / a.length : 0;
    const sd = a => { const m = avg(a); return Math.sqrt(avg(a.map(v => (v - m) * (v - m)))); };
    const val = (p, k) => p[k] || 5;
    const join = names => names.length < 2 ? (names[0] || '') : names.slice(0, -1).join(', ') + ' ו' + names[names.length - 1];

    function isUnrated(p) {
        if (p.votesCount || (p.lockedParams && Object.keys(p.lockedParams).length)) return false;
        return p.isGk ? val(p, 'gkScore') === 5 : STATS.every(k => val(p, k) === 5);
    }

    // מסירות, ואם יש מדד מותאם כמו "ראיית משחק" גם הוא נכנס
    function brainScore(p, brainIds) {
        const extra = brainIds.map(id => p.customStats && p.customStats[id]).filter(v => v > 0);
        return extra.length ? 0.6 * val(p, 'pas') + 0.4 * avg(extra) : val(p, 'pas');
    }

    function analyze(teams, opts) {
        opts = opts || {};
        const names = opts.names || [];
        const hadGk = opts.hasFixedGk || [];
        const inTeam = i => names[i] ? names[i].replace(/^קבוצה /, 'בקבוצה ה') : `בקבוצה ${i + 1}`;
        const brainIds = (opts.customParams || []).filter(c => BRAIN_RE.test(c.name || '')).map(c => c.id);

        const all = teams.map(t => (t || []).filter(Boolean));
        const field = all.map(t => t.filter(p => !p.isGk));
        const pool = field.flat();
        const unrated = all.flat().filter(isUnrated).map(p => p.name);
        const result = { teams: all.map(() => ({ character: '', notes: [] })), unrated, enough: true };
        if (all.length < 2 || field.some(f => !f.length)) { result.enough = false; return result; }

        const add = (i, type, level, title, text) => result.teams[i].notes.push({ type, level, title, text });

        // ===== שוערים קבועים: נבדק תמיד, לא תלוי בדירוגים =====
        all.forEach((t, i) => {
            const gks = t.filter(p => p.isGk);
            if (gks.length > 1) add(i, 'gk', 3, 'שני שוערים קבועים באותה קבוצה', `${join(gks.map(p => p.name))}: רק אחד מהם יכול לעמוד בשער. כדאי להעביר אחד לקבוצה אחרת.`);
            else if (hadGk[i] && !gks.length) add(i, 'gk', 3, 'הקבוצה נשארה בלי השוער הקבוע שלה', 'השוער עבר בחילוף. כדאי להחליף אותו רק בשוער קבוע אחר.');
        });

        // רוב השחקנים בלי דירוג: אין על מה לבסס דעה
        if (unrated.length * 2 > all.flat().length) { result.enough = false; return result; }

        // ===== פרופיל לכל שחקן, ביחס לשחקני הערב =====
        const base = avg(pool.map(p => val(p, 'atk') - val(p, 'def')));
        const prof = new Map();
        pool.forEach(p => {
            const raw = val(p, 'atk') - val(p, 'def');
            const rel = raw - base;
            prof.set(p, {
                attacker: rel >= T.tendency && raw > 0,
                defender: rel <= -T.tendency && raw < 0,
                brain: brainScore(p, brainIds),
                fwd: 0.65 * val(p, 'atk') + 0.35 * val(p, 'pac'),
                back: val(p, 'def'),
                power: (val(p, 'attScore') + val(p, 'defScore')) / 2
            });
        });
        const of = (p, k) => prof.get(p)[k];
        // בולט = מעל הממוצע של הערב בחצי סטיית תקן לפחות, וגם בפער מורגש
        const bar = k => { const a = pool.map(p => of(p, k)); return avg(a) + Math.max(0.4, T.standout * sd(a)); };
        const bars = { brain: bar('brain'), fwd: bar('fwd'), back: bar('back') };
        const standouts = (i, k) => field[i].filter(p => of(p, k) >= bars[k]).sort((a, b) => of(b, k) - of(a, k));

        const metric = {
            power: field.map(f => avg(f.map(p => of(p, 'power')))),
            brain: field.map(f => avg(f.map(p => of(p, 'brain'))))
        };
        STATS.forEach(k => { metric[k] = field.map(f => avg(f.map(p => val(p, k)))); });
        const gap = (k, i) => metric[k][i] - avg(metric[k].filter((_, j) => j !== i));

        // איפה יש עודף מהסוג שחסר כאן, כדי שהמנהל ידע מאיפה להביא
        function whereToFind(i, list) {
            let best = null;
            field.forEach((_, j) => {
                if (j === i) return;
                const l = list(j);
                if (l.length >= 2 && (!best || l.length > best.l.length)) best = { j, l };
            });
            return best ? ` ${inTeam(best.j)} יש ${best.l.length === 2 ? 'שניים כאלה' : 'כמה כאלה'}: ${join(best.l.slice(0, 3).map(p => p.name))}.` : '';
        }
        const othersHave = (i, k) => field.every((_, j) => j === i || standouts(j, k).length > 0);

        field.forEach((f, i) => {
            const n = f.length;
            const attackers = f.filter(p => of(p, 'attacker'));
            const defenders = f.filter(p => of(p, 'defender'));
            const brains = standouts(i, 'brain'), fwds = standouts(i, 'fwd'), backs = standouts(i, 'back');
            const attackersOf = j => field[j].filter(p => of(p, 'attacker'));
            const defendersOf = j => field[j].filter(p => of(p, 'defender'));

            // --- כוח כללי ---
            const gp = gap('power', i);
            if (gp <= -T.power) add(i, 'weak', gp <= -T.powerHigh ? 3 : 2, 'הקבוצה חלשה מדי',
                'הרמה הכללית שלה נמוכה משאר הקבוצות. כדאי להחליף כאן שחקן חלש בשחקן חזק יותר.');
            else if (gp >= T.power) add(i, 'strong', gp >= T.powerHigh ? 3 : 2, 'הקבוצה חזקה מדי',
                `הרמה הכללית שלה גבוהה משאר הקבוצות. כדאי לוותר על אחד החזקים: ${join([...f].sort((a, b) => of(b, 'power') - of(a, 'power')).slice(0, 2).map(p => p.name))}.`);

            // --- הרכב: הגנתי מדי / התקפי מדי ---
            let tooDef = false, tooAtt = false;
            if (n >= 4) {
                tooDef = defenders.length / n >= T.shapeShare && attackers.length <= 1;
                tooAtt = attackers.length / n >= T.shapeShare && defenders.length <= 1;
                if (tooDef) add(i, 'too-def', 3, 'ההרכב הגנתי מדי',
                    `${defenders.length} מתוך ${n} שחקני השדה הם שחקני הגנה באופי${attackers.length ? `, ורק ${attackers[0].name} מושך קדימה` : ', ואין מי שמושך קדימה'}.${whereToFind(i, attackersOf)}`);
                if (tooAtt) add(i, 'too-att', 3, 'ההרכב התקפי מדי',
                    `${attackers.length} מתוך ${n} שחקני השדה רוצים לתקוף${defenders.length ? `, ורק ${defenders[0].name} שומר מאחור` : ', ואין מי שיישאר לשמור'}. צפויות הרבה מתפרצות נגדכם.${whereToFind(i, defendersOf)}`);
            }

            // --- התקפה ---
            if (!tooDef) {
                if (!fwds.length && othersHave(i, 'fwd')) add(i, 'no-fwd', 3, 'אין התקפה',
                    `אין כאן שחקן שמסוכן מול השער, ובשאר הקבוצות יש.${whereToFind(i, j => standouts(j, 'fwd'))}`);
                else if (gap('atk', i) <= -T.line) add(i, 'low-atk', 2, 'התקפה חלשה ביחס לשאר',
                    fwds.length === 1 ? `כמעט הכול נשען על ${fwds[0].name}. אם שומרים עליו, קשה יהיה להבקיע.` : 'יהיה לקבוצה קשה להבקיע.');
            }
            // --- הגנה ---
            if (!tooAtt) {
                if (!backs.length && othersHave(i, 'back')) add(i, 'no-back', 3, 'אין עוגן בהגנה',
                    `אין כאן שחקן הגנה חזק שיחזיק את הקו האחורי, ובשאר הקבוצות יש.${whereToFind(i, j => standouts(j, 'back'))}`);
                else if (gap('def', i) <= -T.line) add(i, 'low-def', 2, 'הגנה חלשה ביחס לשאר',
                    backs.length === 1 ? `${backs[0].name} נשאר כמעט לבד מאחור.` : 'הקבוצה צפויה לספוג הרבה.');
            }

            // --- כימיה וניהול משחק ---
            const finishers = attackers.filter(p => of(p, 'brain') < avg(pool.map(q => of(q, 'brain'))));
            if (!brains.length && othersHave(i, 'brain')) add(i, 'no-brain', 3, 'אין מי שינהל את המשחק',
                `בלי מוסר בולט, כנראה לא תהיה כימיה והמשחק יהיה מקוטע.${whereToFind(i, j => standouts(j, 'brain'))}`);
            else if (finishers.length >= 3 && brains.length <= 1) add(i, 'selfish', 2, 'הרבה מסיימים, מעט מוסרים',
                `${join(finishers.slice(0, 3).map(p => p.name))} אוהבים לסיים ופחות למסור. הכימיה עלולה להיפגע.`);
            else if (gap('brain', i) <= -T.pas) add(i, 'low-pas', 2, 'חוסר במסירות',
                brains.length === 1 ? `רק ${brains[0].name} מחזיק את המשחק, והשאר מוסרים פחות טוב משאר הקבוצות.` : 'הקבוצה מוסרת פחות טוב מהשאר, ויהיה לה קשה להחזיק בכדור.');

            // --- פיזיות ---
            if (gap('pac', i) <= -T.phys) add(i, 'slow', 2, 'קבוצה איטית', 'היא תתקשה מול מתפרצות של הקבוצות האחרות.');
            if (gap('sta', i) <= -T.phys) add(i, 'tired', 2, 'כושר נמוך', 'היא עלולה להיגמר לקראת סוף הערב.');

            // --- תלות בשחקן אחד ---
            if (n >= 4) {
                const s = [...f].sort((a, b) => of(b, 'power') - of(a, 'power'));
                const rest = avg(s.slice(1).map(p => of(p, 'power')));
                if (of(s[0], 'power') - rest >= T.oneMan && rest < avg(metric.power)) add(i, 'one-man', 1, `הכול תלוי ב${s[0].name}`,
                    'יש פער גדול בינו לבין שאר הקבוצה. ביום חלש שלו היא תתקשה.');
            }

            // --- אופי הקבוצה במשפט אחד ---
            const traits = [['atk', 'חזקה בהתקפה'], ['def', 'חזקה בהגנה'], ['brain', 'מוסרת טוב'], ['pac', 'מהירה'], ['sta', 'עם כושר טוב']]
                .map(([k, w]) => ({ w, g: gap(k, i) })).filter(x => x.g >= 0.35).sort((a, b) => b.g - a.g).slice(0, 2).map(x => x.w);
            const bits = [traits.length ? `קבוצה ${traits.join(', ')}` : 'קבוצה בלי צד בולט'];
            if (brains.length) bits.push(`${brains[0].name} ינהל את המשחק`);
            const scorer = fwds.find(p => p !== brains[0]);
            if (scorer) bits.push(`${scorer.name} יוביל את ההתקפה`);
            result.teams[i].character = bits.join('. ') + '.';

            result.teams[i].notes.sort((a, b) => b.level - a.level);
        });
        return result;
    }

    // מה השתנה בין שתי חוות דעת (לפני ואחרי חילוף)
    function diff(before, after) {
        const flat = r => r.teams.flatMap((t, i) => t.notes.map(n => ({ team: i, type: n.type, title: n.title })));
        const has = (l, x) => l.some(y => y.team === x.team && y.type === x.type);
        const b = flat(before), a = flat(after);
        return { added: a.filter(x => !has(b, x)), solved: b.filter(x => !has(a, x)) };
    }

    const api = { analyze, diff, T };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    else window.TeamReview = api;
})();
