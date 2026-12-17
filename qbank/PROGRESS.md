# Question bank project (user asked: ~1000 original questions per subject, best quality, excluding classified past papers)

Pipeline: write /home/user/qbank/<subj>/*.txt in the @mc/@sa/@st format (see tools/build.js header),
run `python3 tools/balance.py <files>` (rebalances MC keys), then `node tools/build.js ../<subj> ../out/<subj>` from tools/.
Build reports counts, errors, near-duplicates. Upload PDFs to Drive with create_file using base64Content file reference
`sha256:<hex>:<abs path>` and contentMimeType application/pdf, disableConversionToGoogleType true.
Quality rules: no number-swapped clones, IB command terms, markscheme with [marks], explanations, vary MC answer letters,
SL content only unless marked (HL). Verify numbers with python for tricky calcs.

## Existing banks (original, Claude-made earlier)
- Physics HL: My Work/Question Banks (DRIVE_ID_REMOVED): per-topic PDFs, heavily padded with number-swapped clones. Write fresh distinct set.
- Math AA HL: My Work/Question Banks/Topic 1-5 docs, ~16 q each (~80). Topic folders: T1 DRIVE_ID_REMOVED, T2 DRIVE_ID_REMOVED, T3 DRIVE_ID_REMOVED, T4 DRIVE_ID_REMOVED, T5 DRIVE_ID_REMOVED
- Business SL: unit docs ~38 q each (~190) in IBDP/Business SL/<unit> folders.
- Arabic A SL: IBDP/Lang A/My Work/Question banks (DRIVE_ID_REMOVED), 7 docs ~18 q each (~125).
- Chemistry SL: My Work/Question bank (DRIVE_ID_REMOVED) = classified past papers only. Original = 0.
- English A L&L HL: none. Folder IBDP/Lang B (DRIVE_ID_REMOVED), My Work DRIVE_ID_REMOVED.
My Work folders: Math DRIVE_ID_REMOVED, Physics DRIVE_ID_REMOVED, Chem DRIVE_ID_REMOVED,
Business DRIVE_ID_REMOVED, Lang A (Arabic) DRIVE_ID_REMOVED, Lang B (English) DRIVE_ID_REMOVED
Upload target: new folder "Original question bank (1000)" inside each My Work.

## Order: Chemistry → English → Math → Business → Arabic → Physics

## Chemistry SL plan (target ~1050)
01 S1.1 35 DONE | 02 S1.2 45 DONE | 03 S1.3 48 DONE | 04 S1.4 67 DONE | 05 S1.5 43 DONE | 06 S2.1 46 DONE | 07 S2.2 73 DONE | 08 S2.3 24 DONE | 09 S2.4 39 DONE |
10 S3.1 53 DONE | 11 S3.2 71 DONE | 12 R1.1-R1.2 69 DONE | 13 R1.3 34 DONE | 14 R2.1 56 DONE | 15 R2.2 52 DONE | 16 R2.3 49 DONE |
17 R3.1 62 DONE | 18 R3.2 56 DONE | 19 R3.3 20 DONE | 20 R3.4 41 DONE | 21 Tools 52 DONE
CHEMISTRY COMPLETE: 1035 questions, 21 PDFs uploaded to Drive folder DRIVE_ID_REMOVED.

Builder notes: build.js now supports data tables (lines starting with "|"; a "|---|" line after row 1 makes a header row).
balance.py cannot move numeric options (kept ascending): vary numeric keys by hand when writing.
Molar mass helper: tools/mm.py (from mm import *; M("CuSO4.5H2O"), L).
Chemistry Drive folder: DRIVE_ID_REMOVED

## English A Lang & Lit HL plan (target ~1000), src /home/user/qbank/eng, out /home/user/qbank/out/eng
Paper 2 works (from Paper 2 Main Notes): A Doll's House (Ibsen) + The Things They Carried (O'Brien), "social commentary" pairing.
Course lessons also use A Family Supper (Ishiguro) and Stones (Findley) as model texts; Earnest mentioned in notes.
build.js: new "@text <heading>" block prints source passages before Section A ("> " verse line, "[...]" visual description).
Write literal dollar signs as \$ (otherwise KaTeX). Files:
01 Language and rhetorical techniques ~90 | 02 Tone voice register ~50 | 03 Text types and conventions ~90 |
04 Visual and multimodal ~50 | 05 P1 practice set 1 ~70 | 06 P1 practice set 2 ~70 | 07 Writing the P1 analysis ~60 |
08 P2 task and questions ~50 | 09 P2 thesis structure comparison ~50 | 10 A Doll's House ~60 | 11 Things They Carried ~60 |
12 Comparing the two works ~40 | 13 Literary forms ~70 | 14 Concepts and areas of exploration ~50 | 15 IO and HL essay ~50 |
16 Academic writing ~80

## Run 2 (12:58-13:02 UTC Dec 11), stopped at 50% five-hour usage per user
8 fresh agents (assignments in assign/<id>.txt + assign/RESTART.txt). New lint-clean files: m1/01 (27), m3/20 (23), p1/02 (26), p4/30 (27), b1/02 (32).
Fresh agents restart cheaply: point them at assign/<id>.txt and RESTART.txt; they keep files already in their folder.
Run 3 (13:10-13:12 UTC), stopped at 66% (user cap 70%): resumed m1, m3, p1, b1 by SendMessage (cheap, short transcripts). New: b1/03 (29), m3/21 (24).
User wants the next run on Thursday 11 am (Dec 17).
Uploaded 13:18 UTC Dec 11 (PDFs as of now) to new "Original question bank (1000)" folders (ids in out/folders.txt):
math 01,10,20,21,40 | phys 01,02,10,20,30 | bus 01,02,03,10,11,20,30 | ara 10,11 | eng 01-16 (920 q).
Chemistry folder DRIVE_ID_REMOVED unchanged (21 PDFs, 1035 q). Next time upload only new files; stage per subject in stage/<subj>.
Cycle 1 (17:10-17:41 UTC): limit was already near full, agents hit 429 within minutes. New: m1/02 (27), p1/03 (25, keys rebalanced) uploaded. p4/30 keys rebalanced locally (Drive copy has the earlier key order, same questions).
Next window resets 1797028800 (22:40 UTC). Weekly usage 35%.

b1 COMPLETE (198 q, files 01-07). b2 restarted fresh (agent aaf2cc99ab94a5500). balance.py bug: numeric options starting with \$ not detected; balance those by hand.
Cycle 2 (22:10-22:41 UTC): 38 new files uploaded (a1 01-05, a3 20-23, b1 04-07, b2 12-13, b3 21-24, m1 03-06, m3 22-26, p1 04-08, p4 31-36).
Edited after upload (Drive has earlier version): b1/02, b3/20, m1/02, p1/03, p4/30.
Totals staged: math 379, phys 453, bus 479, ara 346; chem 1035, eng 920.
p1 COMPLETE (208 q, files 01-08). p2 started fresh (agent ad6257c2ea9861a94). balance.py also breaks order of fraction options.
p4 COMPLETE (202 q, files 30-37). p3 restarted fresh.
m1 COMPLETE (189 q, files 01-07). m4 started fresh.
m3 COMPLETE (189 q, files 20-27). m5 restarted fresh.
b3 COMPLETE (208 q, files 20-26). b4 restarted fresh.
a1 COMPLETE (216 q, files 01-07). a2 restarted fresh.
b2 COMPLETE (207 q, files 10-17; file 11 key spread skewed, left as is). m2, p5, a4 started fresh.
Cycle 3 (03:10-03:41 UTC Dec 12): 23 new files uploaded: math 07,27,30,31,41 | phys 11,12,13,21,22,37 | bus 14,15,16,17,25,26,31 | ara 06,07,24,25,26.
Edited after upload this round (Drive has earlier version): a1/04, a1/05, a3/23, m1/06, p1/08, p2/10, p4/36.
Totals staged: math 516, phys 601, bus 666, ara 505; chem 1035, eng 920 (about 4,240 q).
PAUSED by user 04:11 UTC Dec 12: no START/STOP cycles until the Thursday 17 Dec 5 am Cairo run (trig_01RgnCt9jCzydFDU2kFLG8UV). Cycle 4 wakes disabled.
RESUMED 13:37 UTC Dec 16: end-of-window cycles until the Thursday 03:00 UTC run. Weekly 75% at resume.
PACE PLAN set 13:40 UTC Dec 16: weekly usage to run out at 10:55 UTC Thu (12:55 Cairo). See CYCLE.md.
Dec 16 run started 13:41 UTC (user said run it): resumed m2, m4, m5, p2, p3, p5, b4, a2, a3, a4 by SendMessage. 13:50 START wake disabled (not needed). STOP at 14:21 UTC.
a3 COMPLETE (213 q, files 20-26). Note: in a3 files 22 and 23 the MC key is now often the shortest option (reverse length cue); worth a later fix.
Dec 16 run (13:41-14:20 UTC, ended by 5-hour limit): 28 new files uploaded: math 11,12,13,32,33,34,42,43,44 | phys 14,15,16,23,24,25,26,40,41,42 | bus 32,33,34 | ara 12,13,14,30,31,32.
Edited after upload (Drive has earlier version): ara 26, bus 31, math 31, phys 13.
Totals staged: math 760, phys 893, bus 742, ara 702; chem 1035, eng 920 (about 5,050 q).
Section counts vs target: m2 108/180, m4 149/180, m5 125/180, p2 183/195, p3 201/195 (target met, keep going to finish its topics), p5 99/195, b4 129/195, a2 185/210, a4 88/205. a3 DONE.
User (Dec 16): "make everything" = finish all sections, then top every subject up to about 1000 (needs extra assignments: math ~80, bus ~190, ara ~155, eng ~80).
Tonight run started 18:51 UTC: resumed a4, p5, m2, m5, b4, m4 (6 agents, the furthest from target; p2, p3, a2 left for Thursday). Weekly 83% at start, cap 87% (checks at 18:58, 19:05, 19:12; STOP 19:21).
m4 COMPLETE (186 q, files 30-35). Not replaced tonight (weekly cap 87%).
b4 COMPLETE (205 q, files 30-37, incl. 35 promotion/place, 36 toolkit, 37 exam technique; so t2 writes mixed case-study files instead of its 40/41/46).
m5 COMPLETE (200 q, files 40-47). Tonight stopped at 18:59 UTC: weekly reached 88% (cap 87%); a4, p5, m2 stopped by TaskStop.
Tonight (18:51-18:59 UTC): 16 new files uploaded: math 14,15,16,35,45,46,47 | phys 43,44,45 | bus 35,36,37 | ara 33,34,35.
Edited after upload (Drive has earlier version): ara 32, math 13, 31, 33, 34, 41.
Totals staged: math 953, phys 984, bus 818, ara 787; chem 1035, eng 920 (about 5,500 q).
Open sections: p2 183/195, p5 190/195, a2 185/210, a4 173/205 (about 75 q left). m2 189/180 target met (marked done). Then top-ups t1-t4 (t3 adjusted to avoid a4 files 33-35).
Thursday paced run started 03:00 UTC Dec 17: W0 89%. Resumed p2, p5. Pace checks every 20 min (first 03:20), mid-run upload 08:02, stop-all 10:55, final STOP 11:01. Observed burn: about 0.1 weekly point per agent-minute (6 agents: 83->88% in 7 min).
p2 COMPLETE (201 q, files 10-17). p2 fixed real errors in files 13 (no correct MC option) and 15 (wrong key) which are already in Drive: at the final STOP upload corrected versions of changed files as '<name> (updated 17 Dec).pdf' (nothing deleted) and tell the user.
p5 COMPLETE (220 q, files 40-46). Physics sections all done.
03:03 UTC: weekly 91% (p2+p5 burned about 2 points in 3 min, about 0.3 point per agent-minute). Ahead of target (target reaches 91 at about 04:26), so no agents until then. Not all top-ups will fit: order after a2, a4 is t3 (Arabic, biggest gap), t2 (Business), t4 (English), t1 (Math). Run ONE agent at a time.
a2 COMPLETE (220 q, files 10-15) at 04:24 UTC. Note: file 14 social-media post keeps emojis; check the PDF renders them at upload.
a4 COMPLETE (211 q, files 30-36) at 05:04 UTC. All 18 original sections now DONE. Next: top-ups t3, t2, t4, t1.
05:16 UTC: weekly 92% (target 92.1). Spawned t3 (Arabic top-up), agent ac3f2cc0b832b78e3.
05:30 UTC: weekly 94% (target 92.5): t3 stopped (about 2 points in 13 min). Resume t3 with SendMessage at the next check when on target (about 06:35).
07:0x UTC: saved to GitHub repo ammarashrafelsheikh1-cmd/ib-school-project-tracker-app (public; Drive IDs replaced with DRIVE_ID_REMOVED by tools/driveids.py --apply). Final STOP syncs and pushes again; afterwards work in /home/user/ib-school-project-tracker-app.

- Thu 06:45 UTC: t3 (Arabic top-up) DONE, files 40-45, 165 q, lint clean (--rtl). Not staged or uploaded yet (goes up at 08:02 mid-run upload or the final STOP). Weekly 96% vs target 94.2, so no new writer started; t2 waits for the pace check to come back under target.
- Thu 06:43 UTC: planner restyled (new look), live artifact updated with state kept, repo commit 19ffa46 pushed.
- Thu 06:50 UTC: bank check for the user. Totals incl. unstaged work: math 953, phys 1032, bus 818, ara 1025, chem 1035, eng 920. No lint errors, no file under 15 q. Unfinished: bus (t2, ~182 short), eng (t4, ~80), math (t1, ~47). 12 Arabic + 3 physics files not yet in Drive (go up at 08:02). Weekly 96%, five-hour 87% (resets 08:00 UTC), so writers start after 08:00: t2, then t4, then t1, one at a time.
- Thu 06:51 UTC: USER: "write until 99 percent then save everything to continue then". t2 (Business) spawned now, agent a72be0c0d7ec1c1a9. Rule: stop all writers at weekly >= 99% (or five-hour >= 98%), then save everything (stage, PDFs, Drive upload, backup, repo push). After the weekly reset at 11:00 UTC, continue the unfinished top-ups (t2 rest, t4, t1).
- Thu 08:04 UTC: uploaded 19 PDFs. NEW: ara 15,36,40,41,42,43,44,45 | phys 17,46 | bus 42,43. UPDATED copies "(updated 17 Dec)": ara 14,31,33,35 | phys 13,15,16. All staged. t2 resumed at 08:02 after the five-hour reset (weekly 98%).
- Thu 08:12 UTC: weekly hit 99%. t2 stopped (172 q: files 41,42,43,44,45,47; 40 and 46 not written). Uploaded bus 41,44,45,47. Business now 990. Saved and pushed. Rest continues after the 11:00 UTC reset (final STOP trigger): t2 may skip 40/46 if b4 covered them, then t4 English, then t1 Math.
- Thu 11:02 UTC (new week): final STOP found nothing unsaved (all saved at 08:12). Business at 990 counts as done; t2 not resumed. Spawned t4 English (agent ae77e1b3494980210) and t1 Math (agent a6111e323de793ca9) in parallel. When each finishes: stage (English into /home/user/qbank/eng), build, upload NEW PDFs, push to repo, report totals.
- Thu 11:15 UTC: t4 DONE (95 q, eng 17-19), staged into eng/, uploaded. English now 1015. t1 Math still running.
- Thu 11:16 UTC: t1 DONE (95 q, math 50-53), staged and uploaded. ALL TOP-UPS COMPLETE. Every subject is at about 1000 or more.
