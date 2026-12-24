/**
 * Text the debater may not have written, in a tag that tells the model it is data.
 *
 * Nothing in the text can open or close that tag. Its bracket is swapped for
 * another and not removed, since what a removal leaves behind can join up into
 * a tag. Any other bracket stays, as debaters write "x < y".
 */
export function quoted(tag: string, text: string): string {
    const bracket = new RegExp(`<(?=(?:\\s*/\\s*)?${tag})`, "gi");
    return `<${tag}>\n${text.replace(bracket, "(")}\n</${tag}>`;
}
