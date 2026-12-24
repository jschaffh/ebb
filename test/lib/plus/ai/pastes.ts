/**
 * Pairings as debaters paste them, each with what a model answers when it reads
 * one as asked, and the round info that should come out.
 */

import type { EventId } from "@/lib/format/events";
import type { AiObject } from "@/lib/plus/ai/port";

export interface PasteCase {
    name: string;
    event: EventId;
    pasted: string;
    answer: AiObject;
    /** What each changed field of Round Info ends up saying. */
    fills: Record<string, string>;
    /** Whether the sides came from the text. */
    sidesKnown?: boolean;
}

/** The day the fixtures are read on. */
export const TODAY = new Date(2026, 11, 20);

interface Team {
    school?: string | null;
    code?: string | null;
    debaters?: { first: string | null; last: string | null }[];
}

const team = ({ school = null, code = null, debaters = [] }: Team = {}) => ({
    school,
    code,
    debaters,
});

/** A model's answer, with nothing found unless a case says so. */
export const answered = (
    found: Partial<Record<string, unknown>> & { aff?: Team; neg?: Team } = {},
): AiObject => ({
    tournament: null,
    round: null,
    flight: null,
    date: null,
    sides_known: true,
    judges: [],
    ...found,
    aff: team(found.aff),
    neg: team(found.neg),
});

export const PASTES: PasteCase[] = [
    {
        name: "an LD round card with one debater named",
        event: "ld",
        pasted: `Round 5 of Varsity Lincoln-Douglas
Start: 11:00 CDT
Room: A108
Competitors
AFF Lynbrook VV
Vikrant : he/him/his
NEG Lynbrook OM
Access Your Ballot
Judging
Shreeram Modi
he/him`,
        answer: answered({
            round: "Round 5",
            aff: {
                school: "Lynbrook",
                code: "VV",
                debaters: [{ first: "Vikrant", last: null }],
            },
            neg: { school: "Lynbrook", code: "OM" },
            judges: ["Shreeram Modi"],
        }),
        fills: {
            round: "Round 5",
            affSchool: "Lynbrook",
            "aff.first": "Vikrant V",
            negSchool: "Lynbrook",
            "neg.first": "O M",
            judge: "Shreeram Modi",
        },
    },
    {
        name: "a Policy round card with one partner named",
        event: "policy",
        pasted: `Round 5 of Policy Debate
Start: 2:30 EDT
Room: 309
Competitors
AFF Stuyvesant WN
NEG McDonogh LK
Henry : He/They
Access Your Ballot
Judging
Shreeram Modi
he/him`,
        answer: answered({
            round: "Round 5",
            aff: { school: "Stuyvesant", code: "WN" },
            neg: { school: "McDonogh", code: "LK", debaters: [{ first: "Henry", last: null }] },
            judges: ["Shreeram Modi"],
        }),
        fills: {
            round: "Round 5",
            affSchool: "Stuyvesant",
            "aff.first": "W",
            "aff.second": "N",
            negSchool: "McDonogh",
            "neg.first": "Henry L (guess)",
            "neg.second": "K",
            judge: "Shreeram Modi",
        },
    },
    {
        name: "a Public Forum card, whose code is two partners",
        event: "pf",
        pasted: `Round 2 of Varsity Public Forum
Competitors
FLIP FOR SIDES:
Stuyvesant WN
Bronx Science CT
Judging
Ari Davidson
she/they
Temitope Ogundare`,
        answer: answered({
            round: "Round 2",
            sides_known: false,
            aff: { school: "Stuyvesant", code: "WN" },
            neg: { school: "Bronx Science", code: "CT" },
            judges: ["Ari Davidson", "Temitope Ogundare"],
        }),
        sidesKnown: false,
        fills: {
            round: "Round 2",
            affSchool: "Stuyvesant",
            "aff.first": "W",
            "aff.second": "N",
            negSchool: "Bronx Science",
            "neg.first": "C",
            "neg.second": "T",
            judge: "Ari Davidson, Temitope Ogundare",
        },
    },
    {
        name: "a card with its flight on the end of the round",
        event: "ld",
        pasted: `Round 3 Flight A of Varsity LD
Competitors
AFF Strake Jesuit SW
NEG Marlborough KM
Judging
Shreeram Modi`,
        // A model that copies the line whole is put right in code.
        answer: answered({
            round: "Round 3 Flight A of Varsity LD",
            aff: { school: "Strake Jesuit", code: "SW" },
            neg: { school: "Marlborough", code: "KM" },
            judges: ["Shreeram Modi"],
        }),
        fills: {
            round: "Round 3",
            flight: "A",
            affSchool: "Strake Jesuit",
            "aff.first": "S W",
            negSchool: "Marlborough",
            "neg.first": "K M",
            judge: "Shreeram Modi",
        },
    },
    {
        name: "a card with the tournament and the date on top",
        event: "policy",
        pasted: `Glenbrooks Speech and Debate Tournament
Sat, Nov 21
Quarterfinals of Policy
Competitors
AFF Glenbrook North AB
NEG Montgomery Bell GH
Judging
Fox, Patrick
Castillo, Chris
Taylor-Ward, Nigel`,
        answer: answered({
            tournament: "Glenbrooks Speech and Debate Tournament",
            date: "Sat, Nov 21",
            round: "Quarterfinals",
            aff: { school: "Glenbrook North", code: "AB" },
            neg: { school: "Montgomery Bell", code: "GH" },
            judges: ["Patrick Fox", "Chris Castillo", "Nigel Taylor-Ward"],
        }),
        fills: {
            tournament: "Glenbrooks Speech and Debate Tournament",
            date: "2026-11-21",
            round: "Quarterfinals",
            affSchool: "Glenbrook North",
            "aff.first": "A",
            "aff.second": "B",
            negSchool: "Montgomery Bell",
            "neg.first": "G",
            "neg.second": "H",
            judge: "Patrick Fox, Chris Castillo, Nigel Taylor-Ward",
        },
    },
    {
        name: "a college entry named for its two partners",
        event: "policy",
        pasted: "R4 Michigan Pierry & Skoulikaris v. Dartmouth Chen/Okafor, judge: Lincoln Garrett",
        answer: answered({
            round: "R4",
            sides_known: false,
            aff: {
                school: "Michigan",
                debaters: [
                    { first: null, last: "Pierry" },
                    { first: null, last: "Skoulikaris" },
                ],
            },
            // The other way a model reads the same shape.
            neg: { school: "Dartmouth", code: "Chen/Okafor" },
            judges: ["Lincoln Garrett"],
        }),
        sidesKnown: false,
        fills: {
            round: "Round 4",
            affSchool: "Michigan",
            "aff.first": "Pierry",
            "aff.second": "Skoulikaris",
            negSchool: "Dartmouth",
            "neg.first": "Chen",
            "neg.second": "Okafor",
            judge: "Lincoln Garrett",
        },
    },
    {
        name: "a schematic row that starts with its flight",
        event: "policy",
        pasted: `A
Peninsula SU
Coppell KT
Fox, Patrick`,
        answer: answered({
            flight: "A",
            sides_known: false,
            aff: { school: "Peninsula", code: "SU" },
            neg: { school: "Coppell", code: "KT" },
            judges: ["Patrick Fox"],
        }),
        sidesKnown: false,
        fills: {
            flight: "A",
            affSchool: "Peninsula",
            "aff.first": "S",
            "aff.second": "U",
            negSchool: "Coppell",
            "neg.first": "K",
            "neg.second": "T",
            judge: "Patrick Fox",
        },
    },
    {
        name: "a schematic row copied onto one line",
        event: "ld",
        pasted: "2 College Prep NT Head-Royce AJ Lopez, Delmy",
        answer: answered({
            flight: "2",
            sides_known: false,
            aff: { school: "College Prep", code: "NT" },
            neg: { school: "Head-Royce", code: "AJ" },
            judges: ["Delmy Lopez"],
        }),
        sidesKnown: false,
        fills: {
            flight: "2",
            affSchool: "College Prep",
            "aff.first": "N T",
            negSchool: "Head-Royce",
            "neg.first": "A J",
            judge: "Delmy Lopez",
        },
    },
    {
        name: "a text blast",
        event: "policy",
        pasted: "[TOC] Round 6 FLT B 3:15p Rm 204: You are NEG vs Emory Rosen & Vale. Judge Dana Whitfield (she/her). 12/19",
        answer: answered({
            tournament: "TOC",
            round: "Round 6",
            flight: "B",
            date: "12/19",
            aff: {
                school: "Emory",
                debaters: [
                    { first: null, last: "Rosen" },
                    { first: null, last: "Vale" },
                ],
            },
            judges: ["Dana Whitfield"],
        }),
        fills: {
            tournament: "TOC",
            round: "Round 6",
            flight: "B",
            date: "2026-12-19",
            affSchool: "Emory",
            "aff.first": "Rosen",
            "aff.second": "Vale",
            judge: "Dana Whitfield",
        },
    },
    {
        name: "a group chat message",
        event: "pf",
        pasted: `omg ok pairings out!! r1 we're con vs Lakeville Norh Kim & Osei
judge is mr. abdullah`,
        answer: answered({
            round: "r1",
            // A corrected name is not what the paste says.
            aff: {
                school: "Lakeville North",
                debaters: [
                    { first: null, last: "Kim" },
                    { first: null, last: "Osei" },
                ],
            },
            judges: ["mr. abdullah"],
        }),
        fills: {
            round: "Round 1",
            affSchool: "Lakeville North (unseen)",
            "aff.first": "Kim",
            "aff.second": "Osei",
            judge: "mr. abdullah",
        },
    },
];
