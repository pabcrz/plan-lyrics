-- La identidad de una canción es su id: título y autor dejan de ser únicos y quedan como índice de búsqueda.
-- Es aditivo en datos: solo se quita una restricción; no se toca ninguna fila.
DROP INDEX "Song_titleKey_authorKey_key";
CREATE INDEX "Song_titleKey_authorKey_idx" ON "Song"("titleKey", "authorKey");
