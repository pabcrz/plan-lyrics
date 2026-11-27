-- A section may be only chords (an intro or an instrumental): its text is then empty. Without chords it still needs text.
ALTER TABLE "LyricsSection" DROP CONSTRAINT "LyricsSection_text_check";
ALTER TABLE "LyricsSection" ADD CONSTRAINT "LyricsSection_text_check" CHECK (char_length("text") <= 4000 AND ("text" <> '' OR "chordPro" IS NOT NULL));
