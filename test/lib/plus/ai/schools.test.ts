import { describe, expect, it } from "vitest";

import { schoolMatch } from "@/lib/plus/ai/schools";

/** Both ways round, since either one may be typed and the other pasted. */
const match = (a: string, b: string) => {
    expect(schoolMatch(b, a), `${b} and ${a}`).toBe(schoolMatch(a, b));
    return schoolMatch(a, b);
};

describe("two names for a school", () => {
    it.each([
        ["Emory", "emory "],
        ["Mt. Hebron", "Mount Hebron"],
        ["St. Francis", "Saint Francis"],
        ["Ft. Worth", "Fort Worth"],
        ["St Marks", "St. Mark's"],
        ["Michigan St", "Michigan State"],
        ["Stuyvesant", "Stuyvesant HS"],
        ["Stuyvesant HS", "Stuyvesant High School"],
        ["KU", "Kansas"],
        ["UK", "Kentucky"],
        ["UMN", "Minnesota"],
    ])("%s is %s", (a, b) => {
        expect(match(a, b)).toBe(2);
    });

    it.each([
        ["Stuy", "Stuyvesant"],
        ["Bx Sci", "Bronx Science"],
        ["Bronx Sci", "Bronx High School of Science"],
        ["Wake", "Wake Forest"],
        ["GBN", "Glenbrook North"],
        ["MBA", "Montgomery Bell"],
        ["MBA", "Montgomery Bell Academy"],
        ["SHS", "Stuyvesant High School"],
        ["UMich", "Michigan"],
        ["UMich", "University of Michigan"],
        ["U of Michigan", "Michigan"],
        ["UIowa", "Iowa"],
        ["UGA", "Georgia"],
        ["OU", "Oklahoma"],
        ["UNT", "North Texas"],
        ["MSU", "Michigan State"],
        ["K-State", "Kansas State"],
    ])("%s may be %s", (a, b) => {
        expect(match(a, b)).toBe(1);
    });

    it.each([
        ["Kansas", "Arkansas"],
        ["Kansas", "Michigan"],
        ["KU", "Kentucky"],
        ["UK", "Kansas"],
        ["Michigan", "Michigan State"],
        ["Mich", "Michigan State"],
        ["UMich", "Michigan State"],
        ["Ohio", "Ohio State"],
        ["Georgia", "Georgia Tech"],
        ["Glenbrook North", "Glenbrook South"],
        ["GBN", "Glenbrook South"],
        ["St. Francis", "St. Mark's"],
        ["UMN", "Montgomery Bell"],
        ["BU", "Boston College"],
        ["Stuyvesant High School", "Bronx High School of Science"],
    ])("%s is not %s", (a, b) => {
        expect(match(a, b)).toBe(0);
    });

    it("says nothing about a blank", () => {
        expect(match("", "Emory")).toBeNull();
        expect(match(" ", "")).toBeNull();
    });
});
