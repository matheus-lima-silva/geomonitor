import { describe, expect, it } from 'vitest';
import {
  compareTowerNumbers, detectKmlLines, mergeTowerCoordinates, parseKmlTowers, parseKmlTowersFromGroup, validateTowerCoordinatesAsString,
} from '../kmlUtils';

describe('kmlUtils', () => {
  it('returns error for invalid kml', () => {
    const parsed = parseKmlTowers('<kml><bad></kml>');
    expect(parsed.rows).toEqual([]);
    expect(parsed.errors.length).toBeGreaterThan(0);
    expect(parsed.meta).toBeTruthy();
    expect(parsed.meta.sigla).toBe('');
    expect(parsed.meta.nome).toBe('');
    expect(parsed.meta.torres).toBe(0);
    expect(parsed.meta.linhaCoordenadas).toEqual([]);
    expect(parsed.meta.linhaNome).toBe('');
  });

  it('flags invalid coordinates', () => {
    const result = validateTowerCoordinatesAsString([{ numero: 'T1', latitude: 'abc', longitude: '10' }]);
    expect(result.hasErrors).toBe(true);
    expect(result.rows[0].error).toContain('Latitude');
  });

  it('parses numbered, portico and suffixed towers from KML points and keeps line metadata', () => {
    const kml = `
      <kml>
        <Document>
          <name>SIMRLE.kmz</name>
          <Placemark>
            <name>SIMRLE1 TRACADO</name>
            <LineString><coordinates>-42,-21,0 -43,-22,0</coordinates></LineString>
          </Placemark>
          <Placemark>
            <name>SIMRLE1 Portico SIM</name>
            <Point><coordinates>-42.79536041,-21.92260055,0</coordinates></Point>
          </Placemark>
          <Placemark>
            <name>SIMRLE1 0001</name>
            <Point><coordinates>-42.79477448,-21.92254088,0</coordinates></Point>
          </Placemark>
          <Placemark>
            <name>SIMRLE1 0163A</name>
            <Point><coordinates>-42.1,-21.1,0</coordinates></Point>
          </Placemark>
          <Placemark>
            <name>SIMRLE1 0163B</name>
            <Point><coordinates>-42.2,-21.2,0</coordinates></Point>
          </Placemark>
        </Document>
      </kml>
    `;

    const parsed = parseKmlTowers(kml);
    expect(parsed.rows.map((r) => r.numero)).toEqual(['0', '1', '163A', '163B']);
    expect(parsed.errors.some((e) => e.includes('Placemark'))).toBe(true);
    expect(parsed.meta.sigla).toBe('SIMRLE');
    expect(parsed.meta.nome).toBe('SIMRLE1 TRACADO');
    expect(parsed.meta.torres).toBe(4);
    expect(Number(parsed.meta.extensao)).toBeCloseTo(151.88, 2);
    expect(parsed.meta.lineStringFound).toBe(true);
    expect(parsed.meta.sourceLabel).toBe('SIMRLE.kmz');
    expect(parsed.meta.linhaNome).toBe('SIMRLE1 TRACADO');
    expect(parsed.meta.linhaCoordenadas).toHaveLength(2);
  });

  it('infers sigla from prefix when second token is portico', () => {
    const kml = `
      <kml>
        <Document>
          <Placemark>
            <name>SIMRLE1 Portico SIM</name>
            <Point><coordinates>-42.79536041,-21.92260055,0</coordinates></Point>
          </Placemark>
        </Document>
      </kml>
    `;

    const parsed = parseKmlTowers(kml);
    expect(parsed.rows.map((r) => r.numero)).toEqual(['0']);
    expect(parsed.meta.sigla).toBe('SIMRLE');
    expect(parsed.meta.nome).toBe('SIMRLE1 Portico SIM');
    expect(parsed.meta.torres).toBe(1);
  });

  it('extracts project name from line placemark and removes circuit suffix', () => {
    const kml = `
      <kml>
        <Document>
          <name>DOCUMENTO-TESTE.kmz</name>
          <Placemark>
            <name>Simplicio - Rocha Leao C1</name>
            <description>SIMRLE1</description>
            <LineString><coordinates>-42,-21,0 -43,-22,0</coordinates></LineString>
          </Placemark>
          <Placemark>
            <name>SIMRLE1 0001</name>
            <Point><coordinates>-42.79477448,-21.92254088,0</coordinates></Point>
          </Placemark>
        </Document>
      </kml>
    `;

    const parsed = parseKmlTowers(kml);
    expect(parsed.meta.nome).toBe('Simplicio - Rocha Leao');
    expect(parsed.meta.linhaFonteKml).toBe('Simplicio - Rocha Leao C1');
  });

  it('extracts sigla from line description when point names do not have prefix', () => {
    const kml = `
      <kml>
        <Document>
          <name>DOCUMENTO-TESTE.kmz</name>
          <Placemark>
            <name>Simplicio - Rocha Leao C1</name>
            <description>SIMRLE1</description>
            <LineString><coordinates>-42,-21,0 -43,-22,0</coordinates></LineString>
          </Placemark>
          <Placemark>
            <name>0001</name>
            <Point><coordinates>-42.79477448,-21.92254088,0</coordinates></Point>
          </Placemark>
        </Document>
      </kml>
    `;

    const parsed = parseKmlTowers(kml);
    expect(parsed.meta.sigla).toBe('0001');
  });

  it('selects the longest linestring when multiple lines are present', () => {
    const kml = `
      <kml>
        <Document>
          <name>LINHAS.kml</name>
          <Placemark>
            <name>Linha Curta C1</name>
            <description>SHORT1</description>
            <LineString><coordinates>-42,-21,0 -42.001,-21.001,0</coordinates></LineString>
          </Placemark>
          <Placemark>
            <name>Linha Longa C2</name>
            <description>LONG2</description>
            <LineString><coordinates>-42,-21,0 -43,-22,0 -44,-23,10</coordinates></LineString>
          </Placemark>
        </Document>
      </kml>
    `;

    const parsed = parseKmlTowers(kml);
    expect(parsed.meta.linhaFonteKml).toBe('Linha Longa C2');
    expect(parsed.meta.linhaNome).toBe('Linha Longa');
    expect(parsed.meta.linhaCoordenadas).toHaveLength(3);
    expect(Number(parsed.meta.extensao)).toBeCloseTo(303.27, 2);
    expect(parsed.meta.sigla).toBe('LONG');
  });

  it('treats suffixed towers as distinct ids', () => {
    const result = validateTowerCoordinatesAsString([
      { numero: '163A', latitude: '-21.1', longitude: '-42.1' },
      { numero: '163B', latitude: '-21.2', longitude: '-42.2' },
    ]);

    expect(result.hasErrors).toBe(false);
    expect(result.rows[0].error).toBe('');
    expect(result.rows[1].error).toBe('');
  });

  it('overrides existing tower by imported one', () => {
    const merged = mergeTowerCoordinates(
      [{ numero: '1', latitude: '-10.0', longitude: '-40.0', origem: 'manual' }],
      [{ numero: '1', latitude: '-11.0', longitude: '-41.0' }],
    );
    expect(merged).toHaveLength(1);
    expect(merged[0].latitude).toBe('-11');
    expect(merged[0].origem).toBe('kml');
  });

  it('sorts tower ids naturally by number and suffix', () => {
    const ordered = ['163A', '2', '163B', '163', '10', '1'].sort(compareTowerNumbers);
    expect(ordered).toEqual(['1', '2', '10', '163', '163A', '163B']);
  });
  it('parses tower numbers with spaces before suffix (e.g. Torre 1 A) correctly', () => {
    const kml = `
      <kml>
        <Document>
          <Placemark>
            <name>Torre 1 A</name>
            <Point><coordinates>-42,-21,0</coordinates></Point>
          </Placemark>
          <Placemark>
            <name>T 02 B</name>
            <Point><coordinates>-42,-21,0</coordinates></Point>
          </Placemark>
        </Document>
      </kml>
    `;

    const parsed = parseKmlTowers(kml);
    expect(parsed.rows.map((r) => r.numero)).toEqual(['1A', '2B']);
  });

  it('parses bare digit-led tower names without the "T" prefix (e.g. 610A, 0163A)', () => {
    const kml = `
      <kml>
        <Document>
          <Placemark>
            <name>610A</name>
            <description>22711</description>
            <Point><coordinates>-46.5,-23.8,0</coordinates></Point>
          </Placemark>
          <Placemark>
            <name>0163A</name>
            <Point><coordinates>-46.4,-23.7,0</coordinates></Point>
          </Placemark>
        </Document>
      </kml>
    `;

    const parsed = parseKmlTowers(kml);
    // Antes do fix, "610A" caia na guarda de token misto unico e puxava "22711" da descricao.
    expect(parsed.rows.map((r) => r.numero)).toEqual(['610A', '163A']);
  });

  it('still ignores letter-led single mixed tokens (sigla-like) as towers', () => {
    const kml = `
      <kml>
        <Document>
          <Placemark>
            <name>C2</name>
            <Point><coordinates>-46.5,-23.8,0</coordinates></Point>
          </Placemark>
          <Placemark>
            <name>SIMRLE1</name>
            <Point><coordinates>-46.4,-23.7,0</coordinates></Point>
          </Placemark>
        </Document>
      </kml>
    `;

    const parsed = parseKmlTowers(kml);
    expect(parsed.rows).toEqual([]);
  });

  it('assigns unique suffixes for multiple distinct porticos', () => {
    const kml = `
      <kml>
        <Document>
          <Placemark>
            <name>Portico SE SIM</name>
            <Point><coordinates>-42,-21,0</coordinates></Point>
          </Placemark>
          <Placemark>
            <name>Portico SE SIM</name>
            <Point><coordinates>-42,-21,0</coordinates></Point>
          </Placemark>
          <Placemark>
            <name>Portico SE RLE</name>
            <Point><coordinates>-42,-21,0</coordinates></Point>
          </Placemark>
        </Document>
      </kml>
    `;

    const parsed = parseKmlTowers(kml);
    expect(parsed.rows.map((r) => r.numero)).toEqual(['0', '0', '0A']);
  });

  it('nao le o T do fim da sigla como prefixo de torre (LBAEST1 0001)', () => {
    const kml = `
      <kml>
        <Document>
          <Placemark>
            <name>LBAEST1 Pórtico LBA</name>
            <Point><coordinates>-47.283,-20.155,0</coordinates></Point>
          </Placemark>
          <Placemark>
            <name>LBAEST1 0001</name>
            <Point><coordinates>-47.281,-20.156,0</coordinates></Point>
          </Placemark>
          <Placemark>
            <name>LBAEST1 0002</name>
            <Point><coordinates>-47.279,-20.157,0</coordinates></Point>
          </Placemark>
          <Placemark>
            <name>TPRIDT2 0163A</name>
            <Point><coordinates>-47.1,-20.2,0</coordinates></Point>
          </Placemark>
          <Placemark>
            <name>Torre 12</name>
            <Point><coordinates>-47.2,-20.3,0</coordinates></Point>
          </Placemark>
          <Placemark>
            <name>T-13</name>
            <Point><coordinates>-47.3,-20.4,0</coordinates></Point>
          </Placemark>
        </Document>
      </kml>
    `;

    const parsed = parseKmlTowers(kml);
    expect(parsed.rows.map((r) => r.numero)).toEqual(['0', '1', '2', '163A', '12', '13']);
  });

  describe('detectKmlLines com varios circuitos', () => {
    const linha = '-47.0,-20.0,0 -47.0,-20.05,0 -47.0,-20.1,0';
    function circuito(sigla, deslocLon) {
      const pts = [1, 2, 3].map((n) => `<Placemark><name>${sigla} 000${n}</name><Point><coordinates>${(-47 + deslocLon).toFixed(6)},${(-20 - n * 0.025).toFixed(6)},0</coordinates></Point></Placemark>`).join('');
      return `<Folder><name>${sigla}</name><Placemark><name>Linha ${sigla}</name><LineString><coordinates>${linha}</coordinates></LineString></Placemark>${pts}</Folder>`;
    }
    const kml = (...folders) => `<?xml version="1.0"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>Doc</name><Folder><name>345</name>${folders.join('')}</Folder></Document></kml>`;

    it('circuitos na mesma estrutura ficam numa linha so e leem um circuito', () => {
      const text = kml(circuito('ABCDEF1', 0), circuito('ABCDEF2', 0.0001));
      const result = detectKmlLines(text);
      expect(result.isMultiLine).toBe(true);
      expect(result.lines).toHaveLength(1);
      expect(result.lines[0]).toMatchObject({ sigla: 'ABCDEF', circuitCount: 2, towerCount: 3 });
      expect(result.lines[0].folderIndices).toHaveLength(1);
      const parsed = parseKmlTowersFromGroup(text, result.lines[0].folderIndices);
      expect(parsed.rows.map((r) => r.numero)).toEqual(['1', '2', '3']);
    });

    it('circuitos de mesma rota em torres distintas viram linhas separadas', () => {
      const text = kml(circuito('ABCDEF1', 0), circuito('ABCDEF2', 0.01));
      const result = detectKmlLines(text);
      expect(result.isMultiLine).toBe(true);
      expect(result.lines.map((l) => l.sigla)).toEqual(['ABCDEF', 'ABCDEF2']);
      result.lines.forEach((l) => {
        expect(l.folderIndices).toHaveLength(1);
        expect(l.towerCount).toBe(3);
        expect(l.circuitCount).toBe(1);
      });
    });

    it('sigla terminada em T mantem a numeracao de cada circuito', () => {
      const text = kml(circuito('ABCDET1', 0), circuito('ABCDET2', 0.01));
      const result = detectKmlLines(text);
      expect(result.lines.map((l) => l.sigla)).toEqual(['ABCDET', 'ABCDET2']);
      const parsed = parseKmlTowersFromGroup(text, result.lines[0].folderIndices);
      expect(parsed.rows.map((r) => r.numero)).toEqual(['1', '2', '3']);
    });
  });
});
