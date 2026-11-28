/* Frontend-only Phase 2 analysis workspace. All records and model outputs are synthetic. */
(() => {
    const $ = (selector, root = document) => root.querySelector(selector);
    const content = $("#analysisContent");
    const filterForm = $("#analysisFilters");
    const savedSelect = $("#analysisSavedSelect");
    const status = $("#analysisFilterStatus");
    const years = [2019, 2020, 2021, 2022, 2023, 2024];
    const facilities = [
        { name: "Bluegrass Generating Station", state: "KY", fuel: "Coal", type: "Steam Turbine", program: "ARP" },
        { name: "Riverbend Energy Center", state: "OH", fuel: "Natural Gas", type: "Combined Cycle", program: "CSAPR" },
        { name: "Prairie State Power", state: "IL", fuel: "Coal", type: "Steam Turbine", program: "ARP" },
        { name: "Hoosier Valley Plant", state: "IN", fuel: "Natural Gas", type: "Combined Cycle", program: "CSAPR" },
        { name: "Cumberland Station", state: "TN", fuel: "Coal", type: "Boiler", program: "ARP" },
        { name: "Lakeview Generating", state: "MI", fuel: "Fuel Oil", type: "Boiler", program: "MATS" }
    ];
    const numericFields = {
        co2: { label: "CO₂ emissions", unit: "short tons" },
        so2: { label: "SO₂ emissions", unit: "short tons" },
        nox: { label: "NOₓ emissions", unit: "short tons" },
        gross: { label: "Gross load", unit: "MWh" },
        heatInput: { label: "Heat input", unit: "mmBtu" },
        operatingTime: { label: "Operating time", unit: "hours" },
        previousCo2: { label: "Previous-year CO₂", unit: "short tons" },
        previousSo2: { label: "Previous-year SO₂", unit: "short tons" },
        previousNox: { label: "Previous-year NOₓ", unit: "short tons" },
        co2Intensity: { label: "CO₂ intensity", unit: "short tons/MWh" },
        so2Intensity: { label: "SO₂ intensity", unit: "short tons/MWh" },
        noxIntensity: { label: "NOₓ intensity", unit: "short tons/MWh" },
        heatRate: { label: "Heat rate", unit: "Btu/kWh" },
        co2Yoy: { label: "CO₂ year-over-year absolute change", unit: "short tons" },
        co2YoyPct: { label: "CO₂ year-over-year percentage change", unit: "%" },
        so2Yoy: { label: "SO₂ year-over-year absolute change", unit: "short tons" },
        so2YoyPct: { label: "SO₂ year-over-year percentage change", unit: "%" },
        noxYoy: { label: "NOₓ year-over-year absolute change", unit: "short tons" },
        noxYoyPct: { label: "NOₓ year-over-year percentage change", unit: "%" },
        utilization: { label: "Operating utilization", unit: "%" }
    };
    const derivedDefinitions = {
        co2Intensity: "CO₂ short tons ÷ gross load (MWh)",
        so2Intensity: "SO₂ short tons ÷ gross load (MWh)",
        noxIntensity: "NOₓ short tons ÷ gross load (MWh)",
        heatRate: "Heat input (mmBtu) × 1,000 ÷ gross load (MWh)",
        co2Yoy: "Current-year CO₂ − previous-year CO₂ for the same unit",
        co2YoyPct: "(Current-year CO₂ − previous-year CO₂) ÷ previous-year CO₂ × 100",
        so2Yoy: "Current-year SO₂ − previous-year SO₂ for the same unit",
        so2YoyPct: "(Current-year SO₂ − previous-year SO₂) ÷ previous-year SO₂ × 100",
        noxYoy: "Current-year NOₓ − previous-year NOₓ for the same unit",
        noxYoyPct: "(Current-year NOₓ − previous-year NOₓ) ÷ previous-year NOₓ × 100",
        utilization: "Operating hours ÷ 8,760 × 100"
    };
    const demoFactors = [
        { pollutant: "co2", medium: "air", category: "Global warming", version: "TRACI 2.2", value: 1, unit: "kg CO₂-eq/kg CO₂" },
        { pollutant: "so2", medium: "air", category: "Acidification", version: "TRACI 2.2", value: 1, unit: "kg SO₂-eq/kg SO₂" },
        { pollutant: "nox", medium: "air", category: "Eutrophication", version: "TRACI 2.2", value: 0.13, unit: "kg N-eq/kg NOₓ" }
    ];
    let factors = demoFactors;
    let usingUploadedFactors = false;
    const modelInfo = {
        mean: { name: "Mean baseline", parameters: "Predicts the training-period mean", features: ["training-period mean"], mae: 12400, rmse: 15800, r2: 0.34 },
        linear: { name: "Linear Regression", parameters: "Intercept; numeric and one-hot encoded features", features: ["previous-year CO₂, SO₂ and NOₓ", "gross load", "heat input", "operating time", "fuel", "unit type", "state", "controls", "calendar year", "unit characteristics"], mae: 7900, rmse: 10100, r2: 0.71 },
        rf: { name: "Random Forest", parameters: "100 trees; max depth 8; fixed random state 42", features: ["previous-year CO₂, SO₂ and NOₓ", "gross load", "heat input", "operating time", "fuel", "unit type", "state", "controls", "calendar year", "unit characteristics"], mae: 5900, rmse: 7600, r2: 0.84 }
    };
    const trainingRanges = {
        gross: [80000, 260000],
        heatInput: [600000, 2450000],
        operatingTime: [4200, 8700],
        previousCo2: [40000, 180000],
        previousSo2: [1, 900],
        previousNox: [100, 800]
    };
    const stateCoordinates = {
        KY: [-84.9, 37.8], OH: [-82.8, 40.3], IL: [-89.2, 40.0],
        IN: [-86.1, 40.0], TN: [-86.0, 35.8], MI: [-85.5, 44.3]
    };
    const state = {
        tab: "overview",
        records: [],
        filtered: [],
        chart: null,
        extraCharts: [],
        lastResult: { kind: "dataset", rows: [] },
        stats: { variable: "co2Intensity", group: "none", percentiles: "5,25,50,75,95" },
        compare: { dimension: "state", variable: "co2", first: "", second: "" },
        impact: { pollutant: "co2", category: "Global warming", version: "TRACI 2.2", aggregate: "state" },
        model: "rf",
        scenario: { mode: "range", feature: "gross", baselineUnit: "", min: "", max: "", step: "20000", percent: "10" },
        chartOptions: { type: "line", variable: "co2", group: "state" },
        demoTrained: false
    };

    function escapeHtml(value) {
        return String(value ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;")
            .replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;");
    }

    function number(value, digits = 2) {
        if (typeof digits !== "number") digits = 2;
        return Number.isFinite(value) ? value.toLocaleString(undefined, { maximumFractionDigits: digits }) : "—";
    }

    function toNumber(value) {
        if (value === null || value === undefined || value === "") return Number.NaN;
        const parsed = Number(value);
        return Number.isFinite(parsed) ? parsed : Number.NaN;
    }

    function parseCsv(text) {
        const rows = [];
        let row = [];
        let cell = "";
        let quoted = false;
        let afterQuote = false;
        for (let index = 0; index < text.length; index++) {
            const character = text[index];
            if (quoted) {
                if (character === '"' && text[index + 1] === '"') {
                    cell += '"';
                    index++;
                } else if (character === '"') {
                    quoted = false;
                    afterQuote = true;
                } else {
                    cell += character;
                }
                continue;
            }
            if (afterQuote && character !== "," && character !== "\r" && character !== "\n" && !/\s/.test(character)) {
                throw new Error("Unexpected content after a quoted CSV value.");
            }
            if (character === '"') {
                if (cell.trim()) throw new Error("Unexpected quote in a CSV value.");
                cell = "";
                quoted = true;
                afterQuote = false;
            } else if (character === ",") {
                row.push(cell.trim());
                cell = "";
                afterQuote = false;
            } else if (character === "\r" || character === "\n") {
                if (character === "\r" && text[index + 1] === "\n") index++;
                row.push(cell.trim());
                if (row.some((value) => value !== "")) rows.push(row);
                row = [];
                cell = "";
                afterQuote = false;
            } else if (!afterQuote) {
                cell += character;
            }
        }
        if (quoted) throw new Error("A quoted CSV value is not closed.");
        row.push(cell.trim());
        if (row.some((value) => value !== "")) rows.push(row);
        return rows;
    }

    function parseImpactFactorsCsv(text) {
        const rows = parseCsv(text);
        if (rows.length < 2) throw new Error("The CSV must include a header and at least one factor row.");
        const headers = rows[0].map((header) => header.replace(/^\uFEFF/, "").toLowerCase());
        const required = ["pollutant", "medium", "category", "version", "value", "unit"];
        const indexes = {};
        headers.forEach((header, index) => {
            if (required.includes(header)) {
                if (Object.prototype.hasOwnProperty.call(indexes, header)) {
                    throw new Error(`The "${header}" column appears more than once.`);
                }
                indexes[header] = index;
            }
        });
        const missing = required.filter((header) => !Object.prototype.hasOwnProperty.call(indexes, header));
        if (missing.length) throw new Error(`Missing CSV column(s): ${missing.join(", ")}.`);
        const seen = new Set();
        const parsedFactors = rows.slice(1).map((cells, rowIndex) => {
            const line = rowIndex + 2;
            if (cells.length !== headers.length) throw new Error(`CSV row ${line} has the wrong number of columns.`);
            const factor = Object.fromEntries(required.map((header) => [header, cells[indexes[header]]]));
            factor.pollutant = factor.pollutant.toLowerCase();
            factor.medium = factor.medium.toLowerCase();
            factor.value = Number(factor.value);
            if (!["co2", "so2", "nox"].includes(factor.pollutant)) {
                throw new Error(`CSV row ${line}: pollutant must be co2, so2, or nox.`);
            }
            if (factor.medium !== "air") throw new Error(`CSV row ${line}: medium must be air.`);
            if (!factor.category || !factor.version || !factor.unit) {
                throw new Error(`CSV row ${line}: category, version, and unit are required.`);
            }
            if (!Number.isFinite(factor.value) || factor.value < 0) {
                throw new Error(`CSV row ${line}: value must be a non-negative number.`);
            }
            const key = `${factor.pollutant}|${factor.medium}|${factor.category}|${factor.version}`;
            if (seen.has(key)) throw new Error(`CSV row ${line} duplicates a pollutant, medium, category, and version.`);
            seen.add(key);
            return factor;
        });
        return parsedFactors;
    }

    function divide(numerator, denominator) {
        return Number.isFinite(numerator) && Number.isFinite(denominator) && denominator !== 0
            ? numerator / denominator
            : Number.NaN;
    }

    function mean(values) {
        const valid = values.filter(Number.isFinite);
        return valid.length ? valid.reduce((total, value) => total + value, 0) / valid.length : Number.NaN;
    }

    function quantile(values, fraction) {
        const valid = values.filter(Number.isFinite).sort((a, b) => a - b);
        if (!valid.length) return Number.NaN;
        const position = (valid.length - 1) * fraction;
        const lower = Math.floor(position);
        const upper = Math.ceil(position);
        return valid[lower] + (valid[upper] - valid[lower]) * (position - lower);
    }

    function unique(values) {
        return [...new Set(values.filter((value) => value !== null && value !== undefined && value !== ""))];
    }

    function makeRecord(facility, facilityIndex, unitIndex, year, yearIndex, datasetId) {
        const fuelFactor = facility.fuel === "Coal" ? 0.094 : facility.fuel === "Natural Gas" ? 0.053 : 0.078;
        const gross = 82000 + facilityIndex * 17000 + unitIndex * 10500 + yearIndex * 6200;
        const heatInput = gross * (facility.fuel === "Natural Gas" ? 7.3 : facility.fuel === "Fuel Oil" ? 10.1 : 10.4);
        const operatingTime = 5000 + facilityIndex * 390 + unitIndex * 470 + yearIndex * 95;
        const hasControls = (facilityIndex + unitIndex) % 3 !== 0;
        const record = {
            datasetId,
            source: datasetId === "campd-demo" ? "CAMPD sample (synthetic)" : "Scenario sample (synthetic)",
            facility: facility.name,
            facilityId: `D${String(facilityIndex + 1).padStart(3, "0")}`,
            state: facility.state,
            unit: `${facility.state}-${facilityIndex + 1}${unitIndex + 1}`,
            fuel: facility.fuel,
            unitType: facility.type,
            program: facility.program,
            controls: hasControls ? (facilityIndex % 2 ? "SCR / scrubber" : "Low-NOx burner / scrubber") : "None",
            hasControls,
            year,
            gross: Math.round(gross),
            heatInput: Math.round(heatInput),
            operatingTime: Math.min(8760, operatingTime),
            co2: Math.round(heatInput * fuelFactor * (1 + yearIndex * 0.002)),
            so2: Math.round(heatInput * (facility.fuel === "Natural Gas" ? 0.000018 : 0.00031)),
            nox: Math.round(heatInput * (facility.fuel === "Natural Gas" ? 0.00012 : 0.00019))
        };
        if (facilityIndex === 2 && unitIndex === 1 && year === 2024) {
            record.co2 = Math.round(record.co2 * 2.8);
            record.syntheticAnomaly = true;
        }
        if (facilityIndex === 2 && unitIndex === 1 && year === 2020) record.co2 = null;
        if (facilityIndex === 4 && unitIndex === 0 && year === 2021) record.heatInput = null;
        if (facilityIndex === 5 && unitIndex === 1 && year === 2022) record.operatingTime = null;
        if (facilityIndex === 1 && unitIndex === 0 && year === 2023) record.gross = null;
        if (facilityIndex === 3 && unitIndex === 1 && year === 2024) record.so2 = null;
        return record;
    }

    async function loadRecords() {
        const data = await apiRequest("/analysis/records", { method: "GET" });
        state.records = data.items.map((record) => ({ ...record, datasetId: record.source }));
        state.records.forEach((record) => {
            ["co2", "so2", "nox"].forEach((pollutant) => {
                const value = toNumber(record[pollutant]);
                const previousValue = toNumber(record[`previous${pollutant.charAt(0).toUpperCase()}${pollutant.slice(1)}`]);
                const absolute = Number.isFinite(value) && Number.isFinite(previousValue) ? value - previousValue : Number.NaN;
                record[`${pollutant}Yoy`] = absolute;
                record[`${pollutant}YoyPct`] = divide(absolute, previousValue) * 100;
            });
        });
    }

    async function init() {
        try {
            await loadRecords();
            try { await loadFactorsExcel(); } catch (error) { console.warn(error.message); }
        } catch (error) {
            status.textContent = error.message;
            return;
        }
        const datasets = unique(state.records.map((row) => row.source)).sort();
        $("#analysisDataset").innerHTML = `<option value="">All datasets</option>` + datasets.map((name) => `<option value="${escapeHtml(name)}">${escapeHtml(name)}</option>`).join("");
        refreshFilterOptions();
        $("#analysisFromYear").value = "";
        $("#analysisToYear").value = "";
        applyUrlFilters();
        refreshFilterOptions();
        refreshSavedSelect();
        bindEvents();
        state.filtered = filterRows();
        status.textContent = `${state.filtered.length.toLocaleString()} records loaded.`;
    }

    function metric(record, key) {
        switch (key) {
            case "co2Intensity": return divide(toNumber(record.co2), toNumber(record.gross));
            case "so2Intensity": return divide(toNumber(record.so2), toNumber(record.gross));
            case "noxIntensity": return divide(toNumber(record.nox), toNumber(record.gross));
            case "heatRate": return divide(toNumber(record.heatInput) * 1000, toNumber(record.gross));
            case "utilization": return divide(toNumber(record.operatingTime), 8760) * 100;
            default: return toNumber(record[key]);
        }
    }

    function selectOptions(values, selected = "", firstLabel = "") {
        const first = firstLabel ? `<option value="">${escapeHtml(firstLabel)}</option>` : "";
        return first + values.map((value) =>
            `<option value="${escapeHtml(value)}"${String(value) === String(selected) ? " selected" : ""}>${escapeHtml(value)}</option>`
        ).join("");
    }

    function refreshFilterOptions() {
        const dataset = $("#analysisDataset").value;
        const datasetRows = state.records.filter((row) => !dataset || row.datasetId === dataset);
        const uniqueYears = unique(datasetRows.map((row) => row.year)).sort((a, b) => a - b)
        const choices = [
            ["#analysisFromYear", uniqueYears, "From year"],
            ["#analysisToYear", uniqueYears, "To year"],
            ["#analysisState", unique(datasetRows.map((row) => row.state)).sort(), "All states"],
            ["#analysisFacility", unique(datasetRows.map((row) => row.facility)).sort(), "All facilities"],
            ["#analysisUnit", unique(datasetRows.map((row) => row.unit)).sort(), "All units"],
            ["#analysisFuel", unique(datasetRows.map((row) => row.fuel)).sort(), "All fuels"],
            ["#analysisUnitType", unique(datasetRows.map((row) => row.unitType)).sort(), "All unit types"],
            ["#analysisProgram", unique(datasetRows.map((row) => row.program)).sort(), "All programs"]
        ];
        choices.forEach(([selector, values, first]) => {
            const element = $(selector);
            const previous = element.value;
            const hasFirst = selector.endsWith("FromYear") || selector.endsWith("ToYear");
            element.innerHTML = selectOptions(values, previous, hasFirst ? first : first);
            if (previous && [...element.options].some((option) => option.value === previous)) element.value = previous;
        });
    }

    function currentFilters() {
        const formData = new FormData(filterForm);
        return Object.fromEntries([...formData.entries()].map(([key, value]) => [key, String(value).trim()]));
    }

    function applyUrlFilters() {
        const params = new URLSearchParams(location.search);
        const names = ["dataset", "fromYear", "toYear", "state", "facility", "unit", "fuel", "unitType", "control", "program", "minOperatingTime", "minGrossLoad"];
        names.forEach((name) => {
            const value = params.get(name);
            const control = filterForm.elements.namedItem(name);
            if (value !== null && control && [...control.options || []].some((option) => option.value === value)) control.value = value;
            else if (value !== null && control && control.type === "number") control.value = value;
        });
    }

    function updateUrlFilters(filters) {
        const params = new URLSearchParams();
        Object.entries(filters).forEach(([key, value]) => {
            if (value) params.set(key, value);
        });
        try {
            history.replaceState(null, "", `${location.pathname}${params.toString() ? `?${params}` : ""}#analysis`);
        } catch (error) {
            status.textContent = `Filters applied, but URL sharing is unavailable in this browser: ${error.message}`;
        }
    }

    function filterRows(filters = currentFilters()) {
        const from = filters.fromYear ? Number(filters.fromYear) : -Infinity;
        const to = filters.toYear ? Number(filters.toYear) : Infinity;
        const minOperating = filters.minOperatingTime ? Number(filters.minOperatingTime) : -Infinity;
        const minGross = filters.minGrossLoad ? Number(filters.minGrossLoad) : -Infinity;
        return state.records.filter((row) =>
            (!filters.dataset || row.datasetId === filters.dataset) &&
            row.year >= from && row.year <= to &&
            (!filters.state || row.state === filters.state) &&
            (!filters.facility || row.facility === filters.facility) &&
            (!filters.unit || row.unit === filters.unit) &&
            (!filters.fuel || row.fuel === filters.fuel) &&
            (!filters.unitType || row.unitType === filters.unitType) &&
            (!filters.program || row.program === filters.program) &&
            (!filters.control || (filters.control === "yes" ? row.hasControls : !row.hasControls)) &&
            (!filters.minOperatingTime || Number.isFinite(toNumber(row.operatingTime)) && toNumber(row.operatingTime) >= minOperating) &&
            (!filters.minGrossLoad || Number.isFinite(toNumber(row.gross)) && toNumber(row.gross) >= minGross)
        );
    }

    function distinctCount(rows, key) {
        return unique(rows.map((row) => row[key])).length;
    }

    function applyFilters(writeUrl = true) {
        const filters = currentFilters();
        for (const [key, label] of [["minOperatingTime", "minimum operating hours"], ["minGrossLoad", "minimum gross load"]]) {
            if (filters[key] && (!Number.isFinite(Number(filters[key])) || Number(filters[key]) < 0)) {
                notify(`Enter a valid non-negative ${label}.`, true);
                return;
            }
        }
        if (filters.fromYear && filters.toYear && Number(filters.fromYear) > Number(filters.toYear)) {
            notify("The start year must not be later than the end year.", true);
            return;
        }
        refreshFilterOptions();
        state.filtered = filterRows();
        status.textContent = `${state.filtered.length.toLocaleString()} records · ${distinctCount(state.filtered, "facility")} facilities · ${distinctCount(state.filtered, "unit")} units`;
        if (writeUrl) updateUrlFilters(currentFilters());
        state.lastResult = { kind: "dataset", rows: state.filtered };
        renderActive();
    }

    function table(headers, rows, emptyMessage = "No matching records.") {
        const head = `<thead><tr>${headers.map((header) => `<th>${escapeHtml(header.label)}</th>`).join("")}</tr></thead>`;
        const body = rows.length
            ? `<tbody>${rows.map((row) => `<tr>${headers.map((header) => `<td>${escapeHtml(header.format ? header.format(row[header.key], row) : row[header.key] ?? "—")}</td>`).join("")}</tr>`).join("")}</tbody>`
            : `<tbody><tr><td class="empty" colspan="${headers.length}">${escapeHtml(emptyMessage)}</td></tr></tbody>`;
        return `<div class="table-wrap"><table class="analysis-table">${head}${body}</table></div>`;
    }

    function setResult(kind, rows, extra = {}) {
        state.lastResult = { kind, rows, ...extra };
    }

    function resultButtons() {
        return `<div class="table-actions analysis-export-actions">
            <button type="button" class="secondary-button" data-export="csv">Download CSV</button>
            <button type="button" class="secondary-button" data-export="json">Download JSON</button>
        </div>`;
    }

    function renderOverview() {
        const rows = state.filtered;
        const records = [...rows].sort((a, b) => a.year - b.year || a.facility.localeCompare(b.facility));
        const availableVariables = [
            ...Object.values(numericFields).map((field) => ({ variable: field.label, unit: field.unit })),
            { variable: "Facility name / ID", unit: "text / identifier" },
            { variable: "State", unit: "two-letter state code" },
            { variable: "Unit ID", unit: "text / identifier" },
            { variable: "Fuel", unit: "category" },
            { variable: "Unit type", unit: "category" },
            { variable: "Controls", unit: "category" },
            { variable: "Program code", unit: "category" },
            { variable: "Reporting year", unit: "calendar year" },
            { variable: "Dataset source", unit: "text" }
        ];
        const missing = ["co2", "so2", "nox", "gross", "heatInput", "operatingTime"]
            .map((key) => ({ variable: numericFields[key].label, missing: rows.filter((row) => !Number.isFinite(toNumber(row[key]))).length }));
        const columns = [
            { key: "facility", label: "Facility" }, { key: "state", label: "State" },
            { key: "unit", label: "Unit" }, { key: "fuel", label: "Fuel" }, { key: "year", label: "Year" },
            { key: "co2", label: "CO₂ (tons)", format: number }, { key: "co2Intensity", label: "CO₂ intensity", format: number },
            { key: "heatRate", label: "Heat rate", format: number }
        ];
        const preview = records.slice(0, 12).map((row) => ({
            ...row,
            co2Intensity: metric(row, "co2Intensity"),
            heatRate: metric(row, "heatRate")
        }));
        setResult("dataset", rows, { variables: Object.keys(numericFields) });
        return `<section class="panel">
            <div class="analysis-kpis">
                <div><span>Records</span><strong>${rows.length}</strong></div>
                <div><span>Facilities</span><strong>${distinctCount(rows, "facility")}</strong></div>
                <div><span>Units</span><strong>${distinctCount(rows, "unit")}</strong></div>
                <div><span>Years</span><strong>${distinctCount(rows, "year")}</strong></div>
            </div>
            <p class="muted">Source: ${escapeHtml(unique(rows.map((row) => row.source)).join(", ") || "No records")} · Years: ${escapeHtml(unique(rows.map((row) => row.year)).sort((a, b) => a - b).join(", ") || "none")} · All records shown are synthetic demo data.</p>
        </section>
        <section class="panel"><div class="table-heading"><h4>Derived indicators</h4>${resultButtons()}</div>
            <p class="muted">A missing input or zero denominator produces an unavailable value (NaN internally), never a fabricated zero.</p>
            ${table([{ key: "name", label: "Indicator" }, { key: "definition", label: "Definition" }, { key: "unit", label: "Unit" }], Object.entries(derivedDefinitions).map(([key, definition]) => ({ name: numericFields[key].label, definition, unit: numericFields[key].unit })))}
        </section>
        <section class="panel"><div class="table-heading"><h4>Available variables and units</h4></div>
            ${table([{ key: "variable", label: "Variable" }, { key: "unit", label: "Unit / type" }], availableVariables)}
        </section>
        <section class="panel"><div class="table-heading"><h4>Missing-value summary</h4></div>
            ${table([{ key: "variable", label: "Variable" }, { key: "missing", label: "Missing records" }], missing)}
        </section>
        <section class="panel"><div class="table-heading"><h4>Filtered records</h4><span class="muted">Showing ${preview.length} of ${records.length}</span></div>
            ${table(columns, preview)}
        </section>`;
    }

    function describe(values, percentiles) {
        const valid = values.filter(Number.isFinite).sort((a, b) => a - b);
        const result = {
            count: valid.length,
            missing: values.length - valid.length,
            sum: valid.length ? valid.reduce((total, value) => total + value, 0) : Number.NaN,
            min: valid.length ? valid[0] : Number.NaN,
            max: valid.length ? valid[valid.length - 1] : Number.NaN,
            mean: mean(valid),
            median: quantile(valid, 0.5),
            std: valid.length > 1 ? Math.sqrt(valid.reduce((sum, value) => sum + (value - mean(valid)) ** 2, 0) / (valid.length - 1)) : Number.NaN,
            q1: quantile(valid, 0.25),
            q3: quantile(valid, 0.75)
        };
        result.iqr = result.q3 - result.q1;
        result.percentiles = Object.fromEntries(percentiles.map((percentile) => [String(percentile), quantile(valid, percentile / 100)]));
        return result;
    }

    function boxPlotSummary(values) {
        const valid = values.filter(Number.isFinite).sort((a, b) => a - b);
        const q1 = quantile(valid, 0.25);
        const median = quantile(valid, 0.5);
        const q3 = quantile(valid, 0.75);
        const iqr = q3 - q1;
        const lowerFence = q1 - 1.5 * iqr;
        const upperFence = q3 + 1.5 * iqr;
        const inliers = valid.filter((value) => value >= lowerFence && value <= upperFence);
        return {
            min: valid.length ? valid[0] : Number.NaN,
            max: valid.length ? valid[valid.length - 1] : Number.NaN,
            q1, median, q3, iqr, lowerFence, upperFence,
            lowerWhisker: inliers.length ? inliers[0] : Number.NaN,
            upperWhisker: inliers.length ? inliers[inliers.length - 1] : Number.NaN,
            outliers: valid.filter((value) => value < lowerFence || value > upperFence)
        };
    }

    function groupsBy(rows, getGroup) {
        const groups = new Map();
        rows.forEach((row) => {
            const label = String(getGroup(row) ?? "Unknown");
            if (!groups.has(label)) groups.set(label, []);
            groups.get(label).push(row);
        });
        return groups;
    }

    function renderStatistics() {
        const options = Object.entries(numericFields).map(([value, field]) => `<option value="${value}"${state.stats.variable === value ? " selected" : ""}>${escapeHtml(field.label)} (${escapeHtml(field.unit)})</option>`).join("");
        const groups = [["none", "All filtered records"], ["state", "State"], ["facility", "Facility"], ["fuel", "Fuel"], ["year", "Year"], ["unitType", "Unit type"]];
        const statsRows = [];
        const selectedGroup = state.stats.group;
        if (selectedGroup === "none") {
            statsRows.push({ group: "All filtered records", ...describe(state.filtered.map((row) => metric(row, state.stats.variable)), parsePercentiles(state.stats.percentiles)) });
        } else {
            groupsBy(state.filtered, (row) => selectedGroup === "year" ? row.year : row[selectedGroup])
                .forEach((groupRows, label) => statsRows.push({ group: label, ...describe(groupRows.map((row) => metric(row, state.stats.variable)), parsePercentiles(state.stats.percentiles)) }));
            statsRows.sort((a, b) => String(a.group).localeCompare(String(b.group), undefined, { numeric: true }));
        }
        const percentiles = parsePercentiles(state.stats.percentiles);
        const pCols = percentiles.map((p) => ({ key: `p${p}`, label: `P${p}`, format: number }));
        const tableRows = statsRows.map((row) => ({
            ...row,
            ...Object.fromEntries(percentiles.map((p) => [`p${p}`, row.percentiles[String(p)]]))
        }));
        const headers = [
            { key: "group", label: selectedGroup === "none" ? "Group" : selectedGroup },
            { key: "count", label: "Count" }, { key: "missing", label: "Missing" },
            { key: "sum", label: `Sum (${numericFields[state.stats.variable].unit})`, format: number },
            { key: "min", label: "Min", format: number }, { key: "max", label: "Max", format: number },
            { key: "mean", label: "Mean", format: number }, { key: "median", label: "Median", format: number },
            { key: "std", label: "Std dev", format: number }, { key: "q1", label: "Q1", format: number },
            { key: "q3", label: "Q3", format: number }, { key: "iqr", label: "IQR", format: number },
            ...pCols
        ];
        const validSummary = describe(state.filtered.map((row) => metric(row, state.stats.variable)), parsePercentiles(state.stats.percentiles));
        setResult("statistics", statsRows, { variable: state.stats.variable, unit: numericFields[state.stats.variable].unit });
        return `<section class="panel"><h4>Descriptive statistics</h4>
            <form class="analysis-inline-form" data-analysis-form="statistics">
                <label>Variable<select name="variable">${options}</select></label>
                <label>Group by<select name="group">${groups.map(([value, label]) => `<option value="${value}"${state.stats.group === value ? " selected" : ""}>${label}</option>`).join("")}</select></label>
                <label>Percentiles<input name="percentiles" value="${escapeHtml(state.stats.percentiles)}" placeholder="5,25,50,75,95" aria-describedby="percentileHelp"></label>
                <button class="primary-button" type="submit">Calculate</button>
            </form>
            <p class="muted" id="percentileHelp">Enter comma-separated values from 0 to 100. Selected variable unit: ${escapeHtml(numericFields[state.stats.variable].unit)}.</p>
            <p class="analysis-interpretation">${escapeHtml(`${validSummary.count} non-missing values; mean ${number(validSummary.mean)} and median ${number(validSummary.median)} ${numericFields[state.stats.variable].unit}. Results are descriptive and do not establish cause.`)}</p>
            ${resultButtons()}${table(headers, tableRows)}
            ${renderOutlierSummary()}
        </section>`;
    }

    function renderOutlierSummary() {
        const variable = state.stats.variable;
        const values = state.filtered.map((row) => metric(row, variable));
        const summary = boxPlotSummary(values);
        const outliers = state.filtered.map((row) => ({
            facility: row.facility, unit: row.unit, state: row.state, year: row.year,
            value: metric(row, variable)
        })).filter((row) => Number.isFinite(row.value) &&
            (row.value < summary.lowerFence || row.value > summary.upperFence))
            .sort((a, b) => Math.abs(b.value - summary.median) - Math.abs(a.value - summary.median));
        const displayed = outliers.slice(0, 12);
        if (state.lastResult.kind === "statistics") {
            state.lastResult.outliers = displayed;
            state.lastResult.outlierMethod = "Tukey 1.5×IQR fences";
        }
        return `<div class="analysis-subsection">
            <h4>Potential outliers · ${escapeHtml(numericFields[variable].label)}</h4>
            <p class="muted">Tukey rule: values below Q1 − 1.5×IQR or above Q3 + 1.5×IQR are flagged for review. The demo includes a deliberately injected synthetic spike so the screening workflow can be explored; this is not proof of an error.</p>
            <div class="analysis-callout">Lower fence: ${number(summary.lowerFence)} · Upper fence: ${number(summary.upperFence)} ${escapeHtml(numericFields[variable].unit)} · ${outliers.length} flagged record(s).</div>
            ${table([
                { key: "facility", label: "Facility" }, { key: "unit", label: "Unit" },
                { key: "state", label: "State" }, { key: "year", label: "Year" },
                { key: "value", label: numericFields[variable].label, format: number }
            ], displayed, "No values exceed the 1.5×IQR fences.")}
        </div>`;
    }

    function parsePercentiles(value) {
        const values = value.split(",").map((part) => Number(part.trim())).filter((part) => Number.isFinite(part) && part >= 0 && part <= 100);
        return unique([5, 25, 50, 75, 95, ...values]).sort((a, b) => a - b);
    }

    function compareDimensionValue(row, dimension) {
        if (dimension === "controlStatus") return row.hasControls ? "With controls" : "Without controls";
        if (dimension === "period") return String(row.year);
        return String(row[dimension] ?? "Unknown");
    }

    function refreshCompareGroups() {
        const dimension = $("#compareDimension")?.value || state.compare.dimension;
        const values = unique(state.filtered.map((row) => compareDimensionValue(row, dimension))).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
        const first = values.includes(state.compare.first) ? state.compare.first : values[0] || "";
        const second = values.includes(state.compare.second) ? state.compare.second : values.find((value) => value !== first) || first;
        state.compare.first = first;
        state.compare.second = second;
        ["#compareFirst", "#compareSecond"].forEach((selector, index) => {
            const element = $(selector);
            if (element) element.innerHTML = selectOptions(values, index === 0 ? first : second, "Choose group");
        });
    }

    function renderCompare() {
        const dimensions = [
            ["facility", "Facility"], ["unit", "Unit"], ["state", "State"], ["fuel", "Fuel"],
            ["unitType", "Unit type"], ["controlStatus", "With/without control"], ["period", "Year / period"]
        ];
        const metricOptions = Object.entries(numericFields).map(([value, field]) =>
            `<option value="${value}"${state.compare.variable === value ? " selected" : ""}>${escapeHtml(field.label)}</option>`
        ).join("");
        const dimensionOptions = dimensions.map(([value, label]) =>
            `<option value="${value}"${state.compare.dimension === value ? " selected" : ""}>${label}</option>`
        ).join("");
        const groups = groupsBy(state.filtered, (row) => compareDimensionValue(row, state.compare.dimension));
        const groupValues = [...groups.keys()].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
        if (!groupValues.includes(state.compare.first)) state.compare.first = groupValues[0] || "";
        if (!groupValues.includes(state.compare.second)) state.compare.second = groupValues.find((value) => value !== state.compare.first) || state.compare.first;
        const sorted = [...groups.entries()].map(([label, rows]) => ({
            group: label,
            records: rows.length,
            total: rows.reduce((sum, row) => sum + (Number.isFinite(metric(row, state.compare.variable)) ? metric(row, state.compare.variable) : 0), 0),
            mean: mean(rows.map((row) => metric(row, state.compare.variable))),
            intensity: mean(rows.map((row) => metric(row, "co2Intensity")))
        })).sort((a, b) => b.total - a.total);
        const firstRows = groups.get(state.compare.first) || [];
        const secondRows = groups.get(state.compare.second) || [];
        const firstTotal = firstRows.reduce((sum, row) => sum + (Number.isFinite(metric(row, state.compare.variable)) ? metric(row, state.compare.variable) : 0), 0);
        const secondTotal = secondRows.reduce((sum, row) => sum + (Number.isFinite(metric(row, state.compare.variable)) ? metric(row, state.compare.variable) : 0), 0);
        const difference = secondTotal - firstTotal;
        const percent = divide(difference, firstTotal) * 100;
        const selected = {
            first: state.compare.first, second: state.compare.second,
            firstRecords: firstRows.length, secondRecords: secondRows.length,
            firstTotal, secondTotal, difference, percent
        };
        setResult("comparison", sorted, { comparison: selected, variable: state.compare.variable, unit: numericFields[state.compare.variable].unit });
        return `<section class="panel"><h4>Comparative analysis</h4>
            <form class="analysis-inline-form" data-analysis-form="compare">
                <label>Compare by<select name="dimension" id="compareDimension">${dimensionOptions}</select></label>
                <label>Measure<select name="variable">${metricOptions}</select></label>
                <label>Group A<select name="first" id="compareFirst"></select></label>
                <label>Group B<select name="second" id="compareSecond"></select></label>
                <button class="primary-button" type="submit">Compare groups</button>
            </form>
            <div class="analysis-callout">Comparison includes ${escapeHtml(state.compare.first)} and ${escapeHtml(state.compare.second)}. Difference is Group B − Group A; percent change is relative to Group A.</div>
            <div class="analysis-kpis">
                <div><span>${escapeHtml(state.compare.first)} total</span><strong>${number(firstTotal)}</strong></div>
                <div><span>${escapeHtml(state.compare.second)} total</span><strong>${number(secondTotal)}</strong></div>
                <div><span>Absolute difference</span><strong>${number(difference)} ${escapeHtml(numericFields[state.compare.variable].unit)}</strong></div>
                <div><span>Percent difference</span><strong>${number(percent)}%</strong></div>
            </div>
            <p class="analysis-interpretation">${escapeHtml(`${state.compare.second} is ${number(difference)} ${numericFields[state.compare.variable].unit} (${number(percent)}%) compared with ${state.compare.first}. This is a descriptive comparison; group size and operating conditions may differ, so it is not causal.`)}</p>
            ${resultButtons()}${table([{ key: "group", label: "Group / ranking" }, { key: "records", label: "Records" }, { key: "total", label: `Total ${numericFields[state.compare.variable].unit}`, format: number }, { key: "mean", label: "Mean per record", format: number }, { key: "intensity", label: "Mean CO₂ intensity", format: number }], sorted.map((row, index) => ({ ...row, group: `${index + 1}. ${row.group}` })))}
        </section>`;
    }

    function renderImpact() {
        const airFactors = factors.filter((factor) => factor.medium === "air");
        const unique = (values) => [...new Set(values)];
        const pollutantValues = unique(airFactors.map((factor) => factor.pollutant));
        if (!pollutantValues.includes(state.impact.pollutant)) state.impact.pollutant = pollutantValues[0];
        const categoryValues = unique(airFactors
            .filter((factor) => factor.pollutant === state.impact.pollutant)
            .map((factor) => factor.category));
        if (!categoryValues.includes(state.impact.category)) state.impact.category = categoryValues[0];
        const versionValues = unique(airFactors
            .filter((factor) => factor.pollutant === state.impact.pollutant && factor.category === state.impact.category)
            .map((factor) => factor.version));
        if (!versionValues.includes(state.impact.version)) state.impact.version = versionValues[0];
        const selectedFactor = airFactors.find((factor) => factor.pollutant === state.impact.pollutant &&
            factor.category === state.impact.category && factor.version === state.impact.version);
        const aggregationKeys = { facility: "facility", unit: "unit", state: "state", fuel: "fuel", year: "year" };
        const pollutantLabels = { co2: "CO₂", so2: "SO₂", nox: "NOₓ" };
        const groups = new Map();
        let missingMass = 0;
        if (selectedFactor) {
            state.filtered.forEach((row) => {
                const mass = toNumber(row[state.impact.pollutant]);
                if (!Number.isFinite(mass)) {
                    missingMass++;
                    return;
                }
                const group = String(row[aggregationKeys[state.impact.aggregate]]);
                groups.set(group, (groups.get(group) || 0) + mass * 907.18474 * selectedFactor.value);
            });
        }
        const results = [...groups.entries()].map(([group, impact]) => ({ group, impact, perMWh: Number.NaN }))
            .sort((a, b) => b.impact - a.impact);
        if (state.impact.perMWh === "on") {
            results.forEach((result) => {
                const rows = state.filtered.filter((row) => String(row[aggregationKeys[state.impact.aggregate]]) === result.group);
                const totalLoad = rows.reduce((sum, row) => sum + (Number.isFinite(toNumber(row.gross)) ? toNumber(row.gross) : 0), 0);
                result.perMWh = divide(result.impact, totalLoad);
            });
        }
        setResult("impact", results, {
            pollutant: state.impact.pollutant, category: state.impact.category,
            traciVersion: state.impact.version, factor: selectedFactor || null
        });
        const options = (values, selected) => values.map((value) =>
            `<option${value === selected ? " selected" : ""}>${escapeHtml(value)}</option>`
        ).join("");
        // turned accept to excel files since thats the traci file I have; easily changeable--preserved old functions--
        // <button type="button" class="secondary-button" data-action="download-impact-template">Download CSV template</button>
        // ${usingUploadedFactors ? '<button type="button" class="secondary-button" data-action="reset-impact-factors">Restore demo factors</button>' : ""}
        return `<section class="panel"><h4>TRACI impact estimate</h4>
            <div class="analysis-factor-upload">
                <div>
                    <strong>${usingUploadedFactors ? "Your uploaded TRACI factors are active" : "Using illustrative demo factors"}</strong>
                    <p class="muted">Upload Official Traci Excel Sheets Please</p>
                </div>
                <input type="file" id="impactFactorFile" accept=".xlsx,.xls" hidden>
                <button type="button" class="secondary-button" data-action="choose-impact-factors">Upload TRACI Excel</button>
            </div>
            <form class="analysis-inline-form" data-analysis-form="impact">
                <label>Pollutant<select name="pollutant">${options(pollutantValues, state.impact.pollutant)}</select></label>
                <label>Impact category<select name="category">${options(categoryValues, state.impact.category)}</select></label>
                <label>TRACI version<select name="version">${options(versionValues, state.impact.version)}</select></label>
                <label>Aggregate by<select name="aggregate">${options(["facility", "unit", "state", "fuel", "year"], state.impact.aggregate)}</select></label>
                <label class="analysis-checkbox"><input type="checkbox" name="perMWh" id="impactPerMwh"${state.impact.perMWh === "on" ? " checked" : ""}> Show per-MWh intensity</label>
                <button class="primary-button" type="submit">Calculate impact</button>
            </form>
            <p class="analysis-disclaimer"><strong>Potential impact, not measured harm.</strong> Impact results are illustrative, category-specific estimates, not evidence of local environmental or human-health damage.</p>
            <p class="muted">${usingUploadedFactors ? "Uploaded factors are user-provided and have not been independently verified." : "Demo factors are synthetic."} Conversion: short tons × 907.18474 = kilograms. Factors are looked up exactly by pollutant, air medium, category and version; categories are never mixed.</p>
            ${selectedFactor
                ? `<div class="analysis-callout">Matched ${usingUploadedFactors ? "uploaded" : "demo"} factor: ${pollutantLabels[selectedFactor.pollutant]} · ${selectedFactor.medium} · ${escapeHtml(selectedFactor.category)} · ${escapeHtml(selectedFactor.version)} = ${selectedFactor.value} ${escapeHtml(selectedFactor.unit)}. ${missingMass} record(s) were skipped because mass is missing.</div>`
                : `<div class="analysis-callout warning">No exact factor for ${pollutantLabels[state.impact.pollutant]} / air / ${escapeHtml(state.impact.category)} / ${escapeHtml(state.impact.version)}. All records were skipped; no substitute factor was used.</div>`}
            ${resultButtons()}${table([
                { key: "group", label: "Group" },
                { key: "impact", label: selectedFactor ? selectedFactor.unit : "Impact (no matching factor)", format: number },
                { key: "perMWh", label: "Impact per MWh", format: number }
            ], results)}
        </section>`;
    }

    function modelPrediction(record, modelKey) {
        if (modelKey === "mean") return mean(state.filtered.filter((row) => row.year <= 2021).map((row) => toNumber(row.co2)));
        const gross = toNumber(record.gross);
        const heatInput = toNumber(record.heatInput);
        const operatingTime = toNumber(record.operatingTime);
        if (![gross, heatInput, operatingTime].every(Number.isFinite)) return Number.NaN;
        const previousCo2 = toNumber(record.previousCo2);
        const previousTerm = Number.isFinite(previousCo2) ? previousCo2 * 0.08 : 0;
        if (modelKey === "linear") return gross * 0.68 + heatInput * 0.016 + previousTerm;
        const fuelFactor = record.fuel === "Coal" ? 0.094 : record.fuel === "Natural Gas" ? 0.053 : 0.078;
        const controlAdjustment = record.hasControls ? 0.99 : 1;
        return (heatInput * fuelFactor * 0.92 + gross * 0.004 + operatingTime * 0.65 + previousTerm) * controlAdjustment;
    }

    function predictionMetrics(modelKey, sampleRows) {
        const rows = sampleRows.filter((row) => Number.isFinite(toNumber(row.co2)));
        const residuals = rows.map((row) => toNumber(row.co2) - modelPrediction(row, modelKey)).filter(Number.isFinite);
        const mae = mean(residuals.map(Math.abs));
        const rmse = Math.sqrt(mean(residuals.map((value) => value * value)));
        const targetMean = mean(rows.map((row) => toNumber(row.co2)));
        const total = rows.reduce((sum, row) => sum + (toNumber(row.co2) - targetMean) ** 2, 0);
        const unexplained = residuals.reduce((sum, value) => sum + value * value, 0);
        const mape = mean(rows.map((row) => divide(Math.abs(toNumber(row.co2) - modelPrediction(row, modelKey)), Math.abs(toNumber(row.co2))) * 100));
        return { count: residuals.length, mae, rmse, r2: total ? 1 - unexplained / total : Number.NaN, mape };
    }

    function classificationMetrics(classifier, trainingRows, sampleRows, threshold) {
        if (!Number.isFinite(threshold)) {
            return {
                count: 0, truePositive: 0, trueNegative: 0, falsePositive: 0, falseNegative: 0,
                accuracy: Number.NaN, precision: Number.NaN, recall: Number.NaN, f1: Number.NaN
            };
        }
        const trainingLabels = trainingRows.map((row) => toNumber(row.co2))
            .filter(Number.isFinite).map((value) => value >= threshold);
        const majorityPositive = trainingLabels.filter(Boolean).length >= trainingLabels.filter((value) => !value).length;
        const actualRows = sampleRows.filter((row) => Number.isFinite(toNumber(row.co2)));
        let truePositive = 0;
        let trueNegative = 0;
        let falsePositive = 0;
        let falseNegative = 0;
        actualRows.forEach((row) => {
            const actual = toNumber(row.co2) >= threshold;
            const predicted = classifier === "majority"
                ? majorityPositive
                : modelPrediction(row, "rf") >= threshold;
            if (actual && predicted) truePositive++;
            else if (!actual && !predicted) trueNegative++;
            else if (predicted) falsePositive++;
            else falseNegative++;
        });
        const accuracy = divide(truePositive + trueNegative, actualRows.length);
        const precision = divide(truePositive, truePositive + falsePositive);
        const recall = divide(truePositive, truePositive + falseNegative);
        const f1 = divide(2 * precision * recall, precision + recall);
        return { count: actualRows.length, truePositive, trueNegative, falsePositive, falseNegative, accuracy, precision, recall, f1 };
    }

    function renderModels() {
        const rows = state.filtered;
        const residualRows = rows.map((row) => ({
            facility: row.facility, unit: row.unit, year: row.year, actual: toNumber(row.co2),
            predicted: modelPrediction(row, state.model), residual: toNumber(row.co2) - modelPrediction(row, state.model)
        })).filter((row) => Number.isFinite(row.actual) && Number.isFinite(row.predicted))
            .sort((a, b) => Math.abs(b.residual) - Math.abs(a.residual)).slice(0, 8);
        const trainingRows = rows.filter((row) => row.year <= 2021);
        const validationRows = rows.filter((row) => row.year === 2022);
        const testRows = rows.filter((row) => row.year >= 2023);
        const classThreshold = quantile(trainingRows.map((row) => toNumber(row.co2)), 0.5);
        const classificationResults = [
            { name: "Majority-class baseline", description: "Always predicts the majority training class", key: "majority" },
            { name: "Random-forest score rule", description: "Thresholds the synthetic RF-style emissions score", key: "rule" }
        ].map((classifier) => ({
            ...classifier,
            train: classificationMetrics(classifier.key, trainingRows, trainingRows, classThreshold),
            validation: classificationMetrics(classifier.key, trainingRows, validationRows, classThreshold),
            test: classificationMetrics(classifier.key, trainingRows, testRows, classThreshold)
        }));
        const allResults = Object.entries(modelInfo).map(([key, info]) => ({
            key, ...info,
            train: predictionMetrics(key, trainingRows),
            validation: predictionMetrics(key, validationRows),
            test: predictionMetrics(key, testRows)
        }));
        setResult("model-results", allResults, {
            selectedModel: state.model,
            classificationResults,
            classificationThreshold: classThreshold
        });
        const modelOptions = Object.entries(modelInfo).map(([key, info]) =>
            `<option value="${key}"${state.model === key ? " selected" : ""}>${escapeHtml(info.name)}</option>`
        ).join("");
        return `<section class="panel"><h4>Demo model training and evaluation</h4>
            <p class="muted">This frontend-only training control returns deterministic sample reports; it does not fit or persist a real machine-learning model.</p>
            <div class="analysis-callout">Chronological demo split: train 2019–2021 · validation 2022 · test 2023–2024. Categorical variables use one-hot encoding in the example pipeline. Target-year emissions are excluded from features. Random state: 42. Pipeline: demo-v1.</div>
            <button type="button" class="primary-button" data-action="train-demo">Run demo training flow</button>
            <span class="muted">${state.demoTrained ? "Demo training flow completed just now; displayed scores are illustrative." : "No training request is sent."}</span>
            ${resultButtons()}${table([
                { key: "name", label: "Model" },
                { key: "train", label: "Train n · MAE · RMSE · R² · MAPE", format: (value) => `${value.count} · ${number(value.mae)} · ${number(value.rmse)} · ${number(value.r2)} · ${number(value.mape)}%` },
                { key: "validation", label: "Validation n · MAE · RMSE · R² · MAPE", format: (value) => `${value.count} · ${number(value.mae)} · ${number(value.rmse)} · ${number(value.r2)} · ${number(value.mape)}%` },
                { key: "test", label: "Test n · MAE · RMSE · R² · MAPE", format: (value) => `${value.count} · ${number(value.mae)} · ${number(value.rmse)} · ${number(value.r2)} · ${number(value.mape)}%` },
                { key: "parameters", label: "Example parameters" }
            ], allResults)}
        </section>
        <section class="panel"><h4>Classification demo · high vs. lower CO₂</h4>
            <p class="muted">High-emission means at or above the training-period median (${number(classThreshold)} short tons). The median is derived from training rows only. The second row is a transparent score-threshold demonstration, not a trained classifier.</p>
            ${table([
                { key: "name", label: "Demo classifier" },
                { key: "train", label: "Train · accuracy / precision / recall / F1", format: (value) => `${value.count} · ${number(value.accuracy)} / ${number(value.precision)} / ${number(value.recall)} / ${number(value.f1)}` },
                { key: "validation", label: "Validation · accuracy / precision / recall / F1", format: (value) => `${value.count} · ${number(value.accuracy)} / ${number(value.precision)} / ${number(value.recall)} / ${number(value.f1)}` },
                { key: "test", label: "Test · accuracy / precision / recall / F1", format: (value) => `${value.count} · ${number(value.accuracy)} / ${number(value.precision)} / ${number(value.recall)} / ${number(value.f1)}` }
            ], classificationResults)}
            <p class="analysis-disclaimer">Class metrics use synthetic data and a fixed training-derived threshold. They are illustrative only.</p>
        </section>
        <section class="panel"><h4>Example training feature ranges</h4>
            <p class="muted">Synthetic minima and maxima for numeric features in the training period. Categorical variables use encoded categories, not numeric ranges.</p>
            ${table([{ key: "feature", label: "Feature" }, { key: "min", label: "Training min", format: number }, { key: "max", label: "Training max", format: number }], Object.entries(trainingRanges).map(([feature, range]) => ({ feature: numericFields[feature].label, min: range[0], max: range[1] })))}
            <p class="muted">Demo pipeline: frontend-demo-v1 · artifact path: browser-only reference; no joblib model is created or loaded.</p>
        </section>
        <section class="panel"><h4>Model details and demo prediction</h4>
            <form class="analysis-inline-form" data-analysis-form="predict">
                <label>Model<select name="model">${modelOptions}</select></label>
                <label>Previous-year CO₂ (tons)<input name="previousCo2" type="number" min="0" value="75000"></label>
                <label>Gross load (MWh)<input name="gross" type="number" min="0" required value="180000"></label>
                <label>Heat input (mmBtu)<input name="heatInput" type="number" min="0" required value="1750000"></label>
                <label>Operating time (hours)<input name="operatingTime" type="number" min="0" max="8760" required value="7200"></label>
                <label>Fuel<select name="fuel">${selectOptions(["Coal", "Natural Gas", "Fuel Oil"], "Coal")}</select></label>
                <label>Controls<select name="controls">${selectOptions(["Yes", "No"], "Yes")}</select></label>
                <button class="primary-button" type="submit">Predict demo emissions</button>
            </form>
            <div id="predictionResult" class="analysis-callout" hidden></div>
            <p class="analysis-disclaimer">Predictions describe learned associations only; they do not establish causation. This form uses a simplified synthetic formula, not a trained model.</p>
            ${table([
                { key: "name", label: "Model" }, { key: "features", label: "Example features", format: (value) => value.join(", ") },
                { key: "parameters", label: "Parameters" }, { key: "test", label: "Demo test MAE / RMSE / R²", format: (value) => `${number(value.mae)} / ${number(value.rmse)} / ${number(value.r2)}` }
            ], allResults)}
        </section>
        <section class="panel"><h4>Error analysis · ${escapeHtml(modelInfo[state.model].name)}</h4>
            <p class="muted">Largest absolute residuals in the filtered synthetic sample; actual and predicted values are both shown.</p>
            ${table([
                { key: "facility", label: "Facility" }, { key: "unit", label: "Unit" }, { key: "year", label: "Year" },
                { key: "actual", label: "Actual CO₂ (t)", format: number }, { key: "predicted", label: "Predicted CO₂ (t)", format: number },
                { key: "residual", label: "Residual (t)", format: number }
            ], residualRows)}
        </section>`;
    }

    function renderSensitivityScenarios() {
        const modelOptions = Object.entries(modelInfo).map(([key, info]) =>
            `<option value="${key}"${state.model === key ? " selected" : ""}>${escapeHtml(info.name)}</option>`
        ).join("");
        const featureOptions = [
            ["gross", "Gross load (MWh)"], ["heatInput", "Heat input (mmBtu)"], ["operatingTime", "Operating time (hours)"],
            ["previousCo2", "Previous-year CO₂ (tons)"], ["previousSo2", "Previous-year SO₂ (tons)"], ["previousNox", "Previous-year NOₓ (tons)"]
        ].map(([key, label]) => `<option value="${key}"${state.scenario.feature === key ? " selected" : ""}>${label}</option>`).join("");
        const unitChoices = unique(state.filtered.map((row) => row.unit));
        if (!unitChoices.includes(state.scenario.baselineUnit)) state.scenario.baselineUnit = unitChoices[0] || "";
        const unitRows = state.filtered.filter((row) => row.unit === state.scenario.baselineUnit);
        const baseline = unitRows.find((row) => Number.isFinite(toNumber(row[state.scenario.feature]))) || unitRows[0];
        const baseValue = baseline ? toNumber(baseline[state.scenario.feature]) : Number.NaN;
        const low = trainingRanges[state.scenario.feature][0];
        const high = trainingRanges[state.scenario.feature][1];
        const mode = state.scenario.mode;
        const minValue = state.scenario.min !== "" ? Number(state.scenario.min) : Number.isFinite(baseValue) ? Math.max(low, baseValue - 30000) : low;
        const maxValue = state.scenario.max !== "" ? Number(state.scenario.max) : Number.isFinite(baseValue) ? Math.min(high, baseValue + 30000) : high;
        const values = mode === "percent"
            ? [baseValue * (1 - Number(state.scenario.percent) / 100), baseValue, baseValue * (1 + Number(state.scenario.percent) / 100)]
            : buildRange(minValue, maxValue, Number(state.scenario.step), baseValue);
        const curveRows = values.map((value) => {
            const prediction = baseline ? modelPrediction({ ...baseline, [state.scenario.feature]: value }, state.model) : Number.NaN;
            const outOfRange = !Number.isFinite(value) || value < low || value > high;
            return {
                input: value, prediction, baseline: value === baseValue, outOfRange,
                warning: outOfRange ? `Outside training range (${number(low)}–${number(high)}); extrapolation may be unreliable.` : "Within stored training range."
            };
        });
        const baselinePrediction = baseline ? modelPrediction(baseline, state.model) : Number.NaN;
        const scenarioCases = baseline ? [
            { name: "Baseline", row: { ...baseline } },
            { name: "Gross load +10%", row: { ...baseline, gross: Number(baseline.gross) * 1.1 } },
            { name: "Heat input −5%", row: { ...baseline, heatInput: Number(baseline.heatInput) * 0.95 } },
            { name: "Fuel changed to natural gas", row: { ...baseline, fuel: baseline.fuel === "Natural Gas" ? "Coal" : "Natural Gas" } },
            { name: "Controls changed", row: { ...baseline, hasControls: !baseline.hasControls, controls: baseline.hasControls ? "None" : "SCR / scrubber" } },
            { name: "Combined high-efficiency", row: { ...baseline, gross: Number(baseline.gross) * 0.9, heatInput: Number(baseline.heatInput) * 0.9, fuel: "Natural Gas", hasControls: true } }
        ].map(({ name, row }) => {
            const prediction = modelPrediction(row, state.model);
            const grossValue = toNumber(row.gross);
            const heatValue = toNumber(row.heatInput);
            const outOfRange = !Number.isFinite(grossValue) || !Number.isFinite(heatValue) ||
                grossValue < trainingRanges.gross[0] || grossValue > trainingRanges.gross[1] ||
                heatValue < trainingRanges.heatInput[0] || heatValue > trainingRanges.heatInput[1];
            return {
                scenario: name, predicted: prediction,
                change: prediction - baselinePrediction,
                percent: divide(prediction - baselinePrediction, baselinePrediction) * 100,
                outOfRange,
                warning: outOfRange ? "Scenario exceeds stored training ranges; treat as extrapolation." : "Within stored training ranges."
            };
        }) : [];
        setResult("sensitivity-scenarios", scenarioCases, {
            sensitivity: curveRows, baselineUnit: baseline?.unit || null, model: modelInfo[state.model].name,
            modelFeatures: modelInfo[state.model].features, modelParameters: modelInfo[state.model].parameters
        });
        return `<section class="panel"><h4>One-at-a-time sensitivity</h4>
            <p class="analysis-disclaimer">Shows model behavior as one input changes while other inputs stay fixed; it is not a causal effect.</p>
            <form class="analysis-inline-form" data-analysis-form="sensitivity">
                <label>Model<select name="model">${modelOptions}</select></label>
                <label>Baseline unit<select name="baselineUnit">${selectOptions(unitChoices, state.scenario.baselineUnit, "Choose unit")}</select></label>
                <label>Input feature<select name="feature">${featureOptions}</select></label>
                <label>Range mode<select name="mode">${selectOptions(["range", "percent"], mode)}</select></label>
                <label>Minimum<input name="min" type="number" min="0" value="${escapeHtml(minValue)}"></label>
                <label>Maximum<input name="max" type="number" min="0" value="${escapeHtml(maxValue)}"></label>
                <label>Step<input name="step" type="number" min="1" value="${escapeHtml(state.scenario.step)}"></label>
                <label>Percent change ±<input name="percent" type="number" min="1" max="100" value="${escapeHtml(state.scenario.percent)}"></label>
                <button class="primary-button" type="submit">Update curve</button>
            </form>
            <p class="muted">Baseline unit: ${escapeHtml(baseline?.unit || "No filtered unit")} · training range ${number(low)}–${number(high)}. Points outside this range are flagged.</p>
            ${resultButtons()}
            <div class="analysis-chart-wrap"><canvas id="sensitivityDemoChart" aria-label="One-at-a-time sensitivity curve" role="img"></canvas></div>
            <button type="button" class="secondary-button" data-export="image" data-chart-id="sensitivityDemoChart">Download sensitivity image</button>
            ${table([
                { key: "input", label: numericFields[state.scenario.feature].label, format: number },
                { key: "prediction", label: "Predicted CO₂ (tons)", format: number },
                { key: "baseline", label: "Baseline reference", format: (value) => value ? "Yes" : "" },
                { key: "warning", label: "Training-range warning" }
            ], curveRows)}
        </section>
        <section class="panel"><h4>What-if scenario comparison</h4>
            <p class="muted">Gross load +10%, heat input −5%, category changes, and a combined high-efficiency example. Percentage change = (scenario − baseline) ÷ baseline × 100.</p>
            <div class="analysis-chart-wrap"><canvas id="scenarioDemoChart" aria-label="Scenario comparison" role="img"></canvas></div>
            <button type="button" class="secondary-button" data-export="image" data-chart-id="scenarioDemoChart">Download scenario image</button>
            ${table([
                { key: "scenario", label: "Scenario" }, { key: "predicted", label: "Predicted CO₂ (tons)", format: number },
                { key: "change", label: "Absolute change", format: number }, { key: "percent", label: "Percent change", format: (value) => Number.isFinite(value) ? `${number(value)}%` : "—" },
                { key: "warning", label: "Range warning" }
            ], scenarioCases)}
            <p class="analysis-disclaimer">Scenario results show model behavior, not causal effects. Out-of-range values are extrapolations and should be treated cautiously.</p>
        </section>`;
    }

    function buildRange(min, max, step, baseline) {
        if (!Number.isFinite(min) || !Number.isFinite(max) || !Number.isFinite(step) || step <= 0 || min > max) {
            return Number.isFinite(baseline) ? [baseline] : [];
        }
        const output = [];
        for (let value = min; value <= max && output.length < 51; value += step) output.push(value);
        if (output.length < 51 && output[output.length - 1] !== max) output.push(max);
        if (!output.some((value) => value === baseline) && Number.isFinite(baseline) && output.length < 51) output.push(baseline);
        return output.sort((a, b) => a - b);
    }

    function renderCharts() {
        const types = [
            ["line", "Line"], ["groupedBar", "Grouped bar"], ["histogram", "Histogram"],
            ["box", "Box plot"], ["scatter", "Scatter"], ["correlation", "Correlation matrix"],
            ["ranking", "Ranking"], ["state", "State aggregates"], ["map", "Synthetic facility points"]
        ];
        const variableOptions = Object.entries(numericFields).map(([key, item]) =>
            `<option value="${key}"${state.chartOptions.variable === key ? " selected" : ""}>${escapeHtml(item.label)}</option>`
        ).join("");
        const groupOptions = ["state", "facility", "fuel", "year", "unitType", "controlStatus"].map((key) =>
            `<option value="${key}"${state.chartOptions.group === key ? " selected" : ""}>${escapeHtml(key === "controlStatus" ? "Control status" : key)}</option>`
        ).join("");
        setResult("chart-data", [], { chartType: state.chartOptions.type, variable: state.chartOptions.variable });
        return `<section class="panel"><h4>Charts and exports</h4>
            <p class="muted">All charts use the currently filtered synthetic records. Chart data and exports carry the active filters and method notes.</p>
            <form class="analysis-inline-form" data-analysis-form="chart">
                <label>Chart type<select name="type">${types.map(([value, label]) => `<option value="${value}"${value === state.chartOptions.type ? " selected" : ""}>${label}</option>`).join("")}</select></label>
                <label>Variable<select name="variable">${variableOptions}</select></label>
                <label>Group by<select name="group">${groupOptions}</select></label>
                <button class="primary-button" type="submit">Build chart</button>
            </form>
            <div id="analysisChartDescription" class="analysis-callout"></div>
            <div class="analysis-chart-wrap" id="analysisChartArea"><canvas id="analysisDemoChart" role="img" aria-label="Analysis chart"></canvas></div>
            <div class="analysis-chart-data" id="analysisChartDataTable"></div>
            <div class="table-heading"><h4>Download current chart data or analytical result</h4></div>
            ${resultButtons()}
            <button type="button" class="secondary-button" data-export="image">Download chart image</button>
            <p class="muted">CSV and JSON downloads include analysis date, dataset ID, filters, selected variables, indicator definitions, model metadata where relevant, pipeline version, methods, assumptions and limitations.</p>
        </section>`;
    }

    function currentDimension(record, key) {
        return key === "controlStatus" ? (record.hasControls ? "With controls" : "Without controls") : String(key === "year" ? record.year : record[key] ?? "Unknown");
    }

    function correlation(valuesA, valuesB) {
        const pairs = valuesA.map((value, index) => [value, valuesB[index]]).filter(([a, b]) => Number.isFinite(a) && Number.isFinite(b));
        if (pairs.length < 2) return Number.NaN;
        const avgA = mean(pairs.map(([a]) => a));
        const avgB = mean(pairs.map(([, b]) => b));
        const cov = pairs.reduce((sum, [a, b]) => sum + (a - avgA) * (b - avgB), 0);
        const denom = Math.sqrt(pairs.reduce((sum, [a]) => sum + (a - avgA) ** 2, 0) * pairs.reduce((sum, [, b]) => sum + (b - avgB) ** 2, 0));
        return divide(cov, denom);
    }

    function svgStatePoints(rows) {
        const totals = new Map();
        rows.forEach((row) => {
            if (!totals.has(row.facility)) totals.set(row.facility, { state: row.state, total: 0 });
            totals.get(row.facility).total += Number.isFinite(toNumber(row.co2)) ? toNumber(row.co2) : 0;
        });
        const max = Math.max(1, ...[...totals.values()].map((item) => item.total));
        const points = [...totals.entries()].map(([facility, details]) => {
            const [longitude, latitude] = stateCoordinates[details.state];
            const facilityIndex = Math.max(0, facilities.findIndex((item) => item.name === facility));
            const offset = (facilityIndex % 5 - 2) * 0.11;
            const x = 70 + (longitude + 91 + offset) * 28;
            const y = 250 - (latitude - 34 + offset) * 25;
            const radius = 6 + Math.sqrt(details.total / max) * 12;
            return `<g><circle cx="${x}" cy="${y}" r="${radius}" fill="#386c47" fill-opacity=".78" stroke="#fff" stroke-width="2"><title>${escapeHtml(facility)} (${escapeHtml(details.state)}): ${number(details.total)} synthetic short tons CO₂</title></circle><text x="${x}" y="${y + 4}" text-anchor="middle" fill="#fff" font-size="9" font-weight="bold">${facilityIndex + 1}</text></g>`;
        }).join("");
        return `<svg viewBox="0 0 430 290" role="img" aria-label="Synthetic facilities plotted near approximate state centroids"><rect width="430" height="290" rx="8" fill="#f7f9f7"/><text x="14" y="22" fill="#68736e" font-size="12">Synthetic facility points · approximate centroids · size = CO₂</text>${points}</svg>`;
    }

    function buildChart() {
        if (state.chart) {
            state.chart.destroy();
            state.chart = null;
        }
        const type = state.chartOptions.type;
        const variable = state.chartOptions.variable;
        const group = state.chartOptions.group;
        const area = $("#analysisChartArea");
        const description = $("#analysisChartDescription");
        const rows = state.filtered;
        const variableLabel = numericFields[variable].label;
        const variableUnit = numericFields[variable].unit;
        let chartData;
        let config;
        let resultUnits = variableUnit;
        let seriesLabels = [];
        let tooltipFields = [];
        let tableRows = [];
        if (type === "correlation") {
            const keys = ["co2", "so2", "nox", "gross", "heatInput", "co2Intensity"];
            const labels = keys.map((key) => numericFields[key].label);
            resultUnits = "Pearson r";
            seriesLabels = labels;
            tooltipFields = ["variableA", "variableB", "correlation"];
            const matrix = keys.map((a, i) => keys.map((b, j) => correlation(rows.map((row) => metric(row, a)), rows.map((row) => metric(row, b)))));
            area.innerHTML = `<div class="table-wrap"><table class="analysis-matrix"><thead><tr><th></th>${labels.map((label) => `<th>${escapeHtml(label)}</th>`).join("")}</tr></thead><tbody>${matrix.map((line, i) => `<tr><th>${escapeHtml(labels[i])}</th>${line.map((value) => `<td style="background:${Number.isFinite(value) ? value >= 0 ? `rgba(56,108,71,${Math.abs(value) * 0.55})` : `rgba(179,38,30,${Math.abs(value) * 0.45})` : "#eee"}">${number(value, 2)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
            description.textContent = "Pearson correlations use pairwise-complete records; correlation does not imply causation.";
            tableRows = matrix.flatMap((line, i) => line.map((value, j) => ({ variableA: keys[i], variableB: keys[j], correlation: value })));
        } else if (type === "line") {
            const yearsList = unique(rows.map((row) => row.year)).sort((a, b) => a - b);
            const emissions = ["co2", "so2", "nox"].includes(variable);
            const aggregation = emissions ? "annual total" : "annual mean";
            resultUnits = variableUnit;
            seriesLabels = [`${variableLabel} · ${aggregation}`];
            tooltipFields = ["year", "variable", "value", "aggregation"];
            const annualValues = yearsList.map((year) => {
                const values = rows.filter((row) => row.year === year)
                    .map((row) => metric(row, variable)).filter(Number.isFinite);
                return emissions ? (values.length ? values.reduce((total, value) => total + value, 0) : Number.NaN) : mean(values);
            });
            chartData = {
                labels: yearsList,
                datasets: [{
                    label: `${variableLabel} (${variableUnit}) · ${aggregation}`,
                    data: annualValues,
                    borderColor: "#386c47",
                    backgroundColor: "rgba(56,108,71,.2)",
                    tension: 0.25,
                    fill: true
                }]
            };
            config = {
                type: "line", data: chartData,
                options: baseChartOptions("Year", `${aggregation} · ${variableUnit}`)
            };
            description.textContent = `Annual ${emissions ? "totals" : "means"} for ${variableLabel} (${variableUnit}).`;
            tableRows = yearsList.map((year, index) => ({
                year, variable, aggregation, value: annualValues[index]
            }));
        } else if (type === "groupedBar") {
            const yearsList = unique(rows.map((row) => row.year)).sort((a, b) => a - b);
            const pollutants = ["co2", "so2", "nox"];
            resultUnits = "short tons";
            seriesLabels = pollutants.map((key) => numericFields[key].label);
            tooltipFields = ["year", "pollutant", "total"];
            chartData = {
                labels: yearsList,
                datasets: pollutants.map((key, index) => ({
                    label: `${numericFields[key].label} (${numericFields[key].unit})`,
                    data: yearsList.map((year) => {
                        const values = rows.filter((row) => row.year === year)
                            .map((row) => toNumber(row[key])).filter(Number.isFinite);
                        return values.length ? values.reduce((sum, value) => sum + value, 0) : Number.NaN;
                    }),
                    borderColor: ["#386c47", "#c47a2c", "#356ae6"][index],
                    backgroundColor: ["rgba(56,108,71,.2)", "rgba(196,122,44,.65)", "rgba(53,106,230,.65)"][index],
                    tension: 0.25,
                    fill: false
                }))
            };
            config = { type: "bar", data: chartData, options: baseChartOptions("Reporting year", "Total emissions (short tons)") };
            description.textContent = "Grouped annual totals for the three reported pollutants.";
            tableRows = yearsList.flatMap((year) => pollutants.map((key) => ({ year, pollutant: key, total: chartData.datasets[pollutants.indexOf(key)].data[yearsList.indexOf(year)] })));
        } else if (type === "histogram") {
            const values = rows.map((row) => metric(row, variable)).filter(Number.isFinite);
            resultUnits = "record count";
            seriesLabels = [variableLabel];
            tooltipFields = ["bin", "count"];
            const min = values.length ? Math.min(...values) : 0;
            const max = values.length ? Math.max(...values) : 0;
            const bins = 8;
            const width = (max - min) / bins || 1;
            const counts = Array.from({ length: bins }, () => 0);
            values.forEach((value) => counts[Math.min(bins - 1, Math.floor((value - min) / width))]++);
            const labels = counts.map((_, i) => `${number(min + i * width)}–${number(min + (i + 1) * width)}`);
            tableRows = counts.map((count, i) => ({ bin: labels[i], count }));
            config = { type: "bar", data: { labels, datasets: [{ label: `${variableLabel} (${variableUnit})`, data: counts, backgroundColor: "#386c47" }] }, options: baseChartOptions(`${variableLabel} bins`, "Record count") };
            description.textContent = `Histogram of ${variableLabel} (${variableUnit}); ${values.length} non-missing values in eight bins.`;
        } else if (type === "box") {
            seriesLabels = ["Whiskers", "Q1–Q3 box", "Median", "Outliers"];
            tooltipFields = ["group", "lowerWhisker", "q1", "median", "q3", "upperWhisker", "outlierCount"];
            const groupRows = [...groupsBy(rows, (row) => currentDimension(row, group)).entries()].slice(0, 10);
            const labels = [];
            const summaries = [];
            groupRows.forEach(([label, members]) => {
                const summary = boxPlotSummary(members.map((row) => metric(row, variable)));
                if (!Number.isFinite(summary.min)) return;
                labels.push(label);
                summaries.push(summary);
                tableRows.push({
                    group: label, min: summary.min, lowerWhisker: summary.lowerWhisker,
                    q1: summary.q1, median: summary.median, q3: summary.q3,
                    upperWhisker: summary.upperWhisker, max: summary.max,
                    outlierCount: summary.outliers.length
                });
            });
            const allValues = rows.map((row) => metric(row, variable)).filter(Number.isFinite);
            const minValue = allValues.length ? Math.min(...allValues) : 0;
            const maxValue = allValues.length ? Math.max(...allValues) : 1;
            const padding = (maxValue - minValue) * 0.06 || 1;
            const boxPlotDrawer = {
                id: "analysisBoxPlotDrawer",
                afterDatasetsDraw(chart) {
                    const x = chart.scales.x;
                    const y = chart.scales.y;
                    if (!x || !y) return;
                    const context = chart.ctx;
                    context.save();
                    summaries.forEach((summary, index) => {
                        const centerY = y.getPixelForValue(index);
                        const q1X = x.getPixelForValue(summary.q1);
                        const medianX = x.getPixelForValue(summary.median);
                        const q3X = x.getPixelForValue(summary.q3);
                        context.strokeStyle = "#386c47";
                        context.fillStyle = "rgba(56,108,71,.24)";
                        context.lineWidth = 2;
                        context.beginPath();
                        context.moveTo(x.getPixelForValue(summary.lowerWhisker), centerY);
                        context.lineTo(q1X, centerY);
                        context.moveTo(q3X, centerY);
                        context.lineTo(x.getPixelForValue(summary.upperWhisker), centerY);
                        context.moveTo(x.getPixelForValue(summary.lowerWhisker), centerY - 7);
                        context.lineTo(x.getPixelForValue(summary.lowerWhisker), centerY + 7);
                        context.moveTo(x.getPixelForValue(summary.upperWhisker), centerY - 7);
                        context.lineTo(x.getPixelForValue(summary.upperWhisker), centerY + 7);
                        context.stroke();
                        context.fillRect(q1X, centerY - 10, Math.max(1, q3X - q1X), 20);
                        context.strokeRect(q1X, centerY - 10, Math.max(1, q3X - q1X), 20);
                        context.beginPath();
                        context.moveTo(medianX, centerY - 10);
                        context.lineTo(medianX, centerY + 10);
                        context.stroke();
                    });
                    context.restore();
                }
            };
            config = {
                type: "scatter",
                data: { labels, datasets: [{
                    label: "Tukey outliers",
                    data: summaries.flatMap((summary, index) => summary.outliers.map((value) => ({ x: value, y: index }))),
                    backgroundColor: "#b3261e",
                    pointRadius: 4
                }] },
                options: {
                    responsive: true, maintainAspectRatio: false,
                    plugins: { legend: { position: "bottom" } },
                    scales: {
                        x: { type: "linear", min: minValue - padding, max: maxValue + padding, title: { display: true, text: variableUnit } },
                        y: {
                            type: "linear", min: labels.length ? -0.5 : -1, max: labels.length ? labels.length - 0.5 : 1,
                            ticks: { stepSize: 1, callback: (value) => labels[Math.round(value)] ?? "" },
                            title: { display: true, text: group }, grid: { display: false }
                        }
                    }
                },
                plugins: [boxPlotDrawer]
            };
            description.textContent = `Tukey box plot for ${variableLabel}, grouped by ${group}; whiskers stop at the most extreme values within 1.5×IQR, with outliers shown as points.`;
        } else if (type === "scatter") {
            resultUnits = "gross load (MWh), CO₂ (short tons)";
            seriesLabels = ["Unit-year records"];
            tooltipFields = ["label", "gross", "co2"];
            chartData = rows.filter((row) => Number.isFinite(toNumber(row.gross)) && Number.isFinite(toNumber(row.co2)))
                .map((row) => ({ x: toNumber(row.gross), y: toNumber(row.co2), label: `${row.facility} · ${row.year}` }));
            tableRows = chartData.map((point) => ({ label: point.label, gross: point.x, co2: point.y }));
            config = {
                type: "scatter",
                data: { datasets: [{ label: "Unit-year records", data: chartData, backgroundColor: "#386c47" }] },
                options: { ...baseChartOptions("Gross load (MWh)", "CO₂ (short tons)"), plugins: { tooltip: { callbacks: { label: (context) => `${context.raw.label}: ${number(context.raw.x)} MWh, ${number(context.raw.y)} tons` } } } }
            };
            description.textContent = "Gross load versus CO₂ for complete synthetic unit-year records.";
        } else if (type === "ranking" || type === "state") {
            seriesLabels = [variableLabel];
            tooltipFields = ["group", "total"];
            const dimension = type === "state" ? "state" : group;
            const ranked = [...groupsBy(rows, (row) => currentDimension(row, dimension)).entries()].map(([label, members]) => ({
                group: label, total: members.reduce((sum, row) => sum + (Number.isFinite(metric(row, variable)) ? metric(row, variable) : 0), 0)
            })).sort((a, b) => b.total - a.total).slice(0, 12);
            tableRows = ranked;
            config = { type: "bar", data: { labels: ranked.map((item) => item.group), datasets: [{ label: `${variableLabel} (${variableUnit})`, data: ranked.map((item) => item.total), backgroundColor: "#386c47" }] }, options: { ...baseChartOptions(dimension, variableUnit), indexAxis: "y" } };
            description.textContent = type === "state" ? `State totals for ${variableLabel} (${variableUnit}).` : `Top groups ranked by total ${variableLabel} (${variableUnit}).`;
        } else if (type === "map") {
            resultUnits = "short tons CO₂";
            seriesLabels = ["Synthetic facility CO₂ totals"];
            tooltipFields = ["facility", "state", "latitude", "longitude", "co2"];
            area.innerHTML = svgStatePoints(rows);
            description.textContent = "Synthetic facility points are offset from approximate state centroids; they are illustrative, not facility coordinates or a geographic boundary map.";
            tableRows = [...groupsBy(rows, (row) => row.facility).entries()].map(([facility, members]) => {
                const stateCode = members[0].state;
                const [longitude, latitude] = stateCoordinates[stateCode];
                const facilityIndex = Math.max(0, facilities.findIndex((item) => item.name === facility));
                const offset = (facilityIndex % 5 - 2) * 0.11;
                return {
                    facility, state: stateCode, latitude: Number((latitude + offset).toFixed(2)),
                    longitude: Number((longitude + offset).toFixed(2)),
                    co2: members.reduce((sum, row) => sum + (Number.isFinite(toNumber(row.co2)) ? toNumber(row.co2) : 0), 0)
                };
            });
        }
        if (config) {
            area.innerHTML = `<canvas id="analysisDemoChart" role="img" aria-label="${escapeHtml(description.textContent)}"></canvas>`;
            state.chart = new Chart($("#analysisDemoChart"), config);
        }
        state.lastResult = {
            kind: "chart-data", rows: tableRows,
            chartType: type, variable, group,
            title: description.textContent,
            units: resultUnits,
            seriesLabels,
            tooltipFields,
            appliedFilters: currentFilters()
        };
        const chartDataTable = $("#analysisChartDataTable");
        if (chartDataTable) {
            if (tableRows.length) {
                const headers = Object.keys(tableRows[0]).map((key) => ({
                    key, label: key.replace(/[A-Z]/g, (letter) => ` ${letter.toLowerCase()}`)
                }));
                chartDataTable.innerHTML = `<h4>Chart data</h4>${table(headers, tableRows)}`;
            } else {
                chartDataTable.innerHTML = `<h4>Chart data</h4><p class="muted">No chart data for the current filters.</p>`;
            }
        }
    }

    function baseChartOptions(xTitle, yTitle) {
        return {
            responsive: true, maintainAspectRatio: false,
            plugins: { legend: { position: "bottom" } },
            scales: {
                x: { title: { display: true, text: xTitle }, grid: { color: "rgba(38,51,47,.06)" } },
                y: { beginAtZero: true, title: { display: true, text: yTitle }, grid: { color: "rgba(38,51,47,.08)" } }
            }
        };
    }

    function metadata() {
        return {
            analysis_date: new Date().toISOString(),
            dataset_id: currentFilters().dataset,
            filters: currentFilters(),
            variables: state.lastResult.variable ? [state.lastResult.variable] : Object.keys(numericFields),
            units: state.lastResult.units || null,
            series_labels: state.lastResult.seriesLabels || [],
            tooltip_fields: state.lastResult.tooltipFields || [],
            applied_filters: currentFilters(),
            indicator_definitions: derivedDefinitions,
            model_name: state.lastResult.model || modelInfo[state.model]?.name || null,
            model_features: state.lastResult.modelFeatures || modelInfo[state.model]?.features || [],
            model_parameters: state.lastResult.modelParameters || modelInfo[state.model]?.parameters || null,
            train_period: "2019–2021 (demo)",
            validation_period: "2022 (demo)",
            test_period: "2023–2024 (demo)",
            pipeline_version: "frontend-demo-v1",
            method: state.lastResult.title || state.lastResult.kind,
            assumptions: "Synthetic values and simplified demo calculations; missing values are excluded from numeric summaries.",
            limitations: "Not trained on EPA records; not official TRACI factors; descriptive associations are not causal."
        };
    }

    function normalizeForJson(value) {
        if (typeof value === "number" && !Number.isFinite(value)) return null;
        if (Array.isArray(value)) return value.map(normalizeForJson);
        if (value && typeof value === "object") {
            return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, normalizeForJson(item)]));
        }
        return value;
    }

    function download(fileName, text, mimeType) {
        const url = URL.createObjectURL(new Blob([text], { type: mimeType }));
        const link = document.createElement("a");
        link.href = url;
        link.download = fileName;
        document.body.append(link);
        try {
            link.click();
        } finally {
            link.remove();
        }
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    }

    function exportResult(format, chartId) {
        if (format === "image") {
            const chartElement = chartId ? document.getElementById(chartId) : null;
            const area = chartElement?.closest(".analysis-chart-wrap") || $("#analysisChartArea");
            const canvas = area?.querySelector("canvas");
            if (canvas) {
                const link = document.createElement("a");
                link.href = canvas.toDataURL("image/png");
                link.download = `epa-analysis-${chartId || "chart"}.png`;
                document.body.append(link);
                try {
                    link.click();
                } finally {
                    link.remove();
                }
                return;
            }
            const svg = area?.querySelector("svg");
            if (svg) {
                const copy = svg.cloneNode(true);
                copy.setAttribute("xmlns", "http://www.w3.org/2000/svg");
                download(`epa-analysis-${chartId || "chart"}.svg`, new XMLSerializer().serializeToString(copy), "image/svg+xml;charset=utf-8");
                return;
            }
            notify("Build a chart before downloading its image.", true);
            return;
        }
        const output = normalizeForJson({ metadata: metadata(), result: state.lastResult });
        const stem = `epa-analysis-${state.lastResult.kind || "result"}`;
        if (format === "json") {
            download(`${stem}.json`, JSON.stringify(output, null, 2), "application/json;charset=utf-8");
            return;
        }
        let rows = Array.isArray(output.result.rows) ? output.result.rows : [];
        if (Array.isArray(output.result.classificationResults)) {
            rows = [
                ...rows.map((row) => ({ result_type: "regression", ...row })),
                ...output.result.classificationResults.map((row) => ({ result_type: "classification", ...row }))
            ];
        } else if (Array.isArray(output.result.outliers)) {
            rows = [
                ...rows.map((row) => ({ result_type: "statistics", ...row })),
                ...output.result.outliers.map((row) => ({ result_type: "outlier", ...row }))
            ];
        }
        const keys = unique(rows.flatMap((row) => Object.keys(row)));
        const csv = [
            `# Metadata: ${JSON.stringify(output.metadata)}`,
            keys.map(csvCell).join(","),
            ...rows.map((row) => keys.map((key) => csvCell(row[key] && typeof row[key] === "object" ? JSON.stringify(row[key]) : row[key])).join(","))
        ].join("\r\n");
        download(`${stem}.csv`, `\ufeff${csv}`, "text/csv;charset=utf-8");
    }

    function csvCell(value) {
        return `"${String(value ?? "").replaceAll('"', '""')}"`;
    }

    function getSavedAnalyses() {
        try {
            return JSON.parse(localStorage.getItem("epaData.demoSavedAnalyses") || "[]");
        } catch (error) {
            status.textContent = `Could not read saved analyses from this browser: ${error.message}`;
            return [];
        }
    }

    function refreshSavedSelect() {
        const saved = getSavedAnalyses();
        savedSelect.innerHTML = `<option value="">Choose a saved analysis</option>` + saved.map((item) =>
            `<option value="${escapeHtml(item.id)}">${escapeHtml(item.name)}</option>`
        ).join("");
    }

    function notify(message, error = false) {
        status.textContent = message;
        status.classList.toggle("err", error);
    }

    async function loadFactorsExcel() {
        const data = await apiRequest("/traci/factors", { method: "GET" });
        factors = data.items.length ? data.items : demoFactors;
        usingUploadedFactors = data.items.length > 0;
    }

    async function loadImpactFactorsExcel(file) {
        try {
            await apiRequest("/traciUpload", { form: formWith({ file }) });
            await loadFactorsExcel();
            renderActive();
            notify(`Imported TRACI factors from "${file.name}".`);
        } catch (error) {
            notify(`Could not import TRACI file: ${error.message}`, true);
        }
    }

    async function loadImpactFactorsCSV(file) {
        try {
            const uploadedFactors = parseImpactFactorsCsv(await file.text());
            const currentFactor = uploadedFactors.find((factor) =>
                factor.pollutant === state.impact.pollutant &&
                factor.category === state.impact.category &&
                factor.version === state.impact.version
            );
            factors = uploadedFactors;
            usingUploadedFactors = true;
            const selectedFactor = currentFactor || uploadedFactors[0];
            state.impact = {
                ...state.impact,
                pollutant: selectedFactor.pollutant,
                category: selectedFactor.category,
                version: selectedFactor.version
            };
            renderActive();
            notify(`Loaded ${uploadedFactors.length} TRACI factor(s) from "${file.name}".`);
        } catch (error) {
            notify(`Could not load TRACI factors: ${error.message}`, true);
        }
    }

    function renderActive() {
        if (!content) return;
        if (state.chart) {
            state.chart.destroy();
            state.chart = null;
        }
        state.extraCharts.forEach((chart) => chart.destroy());
        state.extraCharts = [];
        const renderers = {
            overview: renderOverview,
            statistics: renderStatistics,
            compare: renderCompare,
            impact: renderImpact,
            models: renderModels,
            scenarios: renderSensitivityScenarios,
            charts: renderCharts
        };
        const render = renderers[state.tab];
        content.innerHTML = render ? render() : renderOverview();
        if (state.tab === "compare") refreshCompareGroups();
        if (state.tab === "charts") buildChart();
        if (state.tab === "scenarios") drawSensitivityAndScenarios();
    }

    function drawSensitivityAndScenarios() {
        const values = state.lastResult.sensitivity || [];
        const sensitivityCanvas = $("#sensitivityDemoChart");
        const scenarioCanvas = $("#scenarioDemoChart");
        if (sensitivityCanvas && values.length) {
            const baselineIndex = values.findIndex((row) => row.baseline);
            const baselineRow = values[baselineIndex];
            const baselineGuides = {
                id: "sensitivityBaselineGuides",
                afterDraw(chart) {
                    if (!baselineRow) return;
                    const x = chart.scales.x;
                    const y = chart.scales.y;
                    const area = chart.chartArea;
                    const context = chart.ctx;
                    context.save();
                    context.strokeStyle = "#c47a2c";
                    context.setLineDash([5, 4]);
                    context.lineWidth = 1;
                    context.beginPath();
                    context.moveTo(x.getPixelForValue(baselineIndex), area.top);
                    context.lineTo(x.getPixelForValue(baselineIndex), area.bottom);
                    context.moveTo(area.left, y.getPixelForValue(baselineRow.prediction));
                    context.lineTo(area.right, y.getPixelForValue(baselineRow.prediction));
                    context.stroke();
                    context.restore();
                }
            };
            state.chart = new Chart(sensitivityCanvas, {
                type: "line",
                data: {
                    labels: values.map((row) => number(row.input)),
                    datasets: [
                        {
                            label: "Predicted CO₂ (tons)", data: values.map((row) => row.prediction),
                            borderColor: "#386c47", backgroundColor: "rgba(56,108,71,.15)", tension: 0.2,
                            pointRadius: values.map((row) => row.baseline || row.outOfRange ? 6 : 3),
                            pointBackgroundColor: values.map((row) => row.outOfRange ? "#b3261e" : row.baseline ? "#c47a2c" : "#386c47"),
                            pointBorderColor: "#ffffff"
                        }
                    ]
                },
                options: {
                    ...baseChartOptions(numericFields[state.scenario.feature].unit, "Predicted CO₂ (tons)"),
                    plugins: {
                        legend: { position: "bottom" },
                        tooltip: {
                            callbacks: {
                                afterLabel(context) {
                                    const row = values[context.dataIndex];
                                    return row.outOfRange ? row.warning : row.baseline ? "Baseline input and prediction" : "";
                                }
                            }
                        }
                    }
                },
                plugins: [baselineGuides]
            });
        }
        const scenarioRows = state.lastResult.rows || [];
        if (scenarioCanvas && scenarioRows.length) {
            const chart = new Chart(scenarioCanvas, {
                type: "bar",
                data: {
                    labels: scenarioRows.map((row) => row.scenario),
                    datasets: [{
                        label: "Predicted CO₂ (tons)",
                        data: scenarioRows.map((row) => row.predicted),
                        backgroundColor: scenarioRows.map((row) => row.outOfRange ? "#b3261e" : "#386c47")
                    }]
                },
                options: {
                    ...baseChartOptions("Scenario", "Predicted CO₂ (tons)"),
                    plugins: {
                        legend: { position: "bottom" },
                        tooltip: {
                            callbacks: {
                                afterLabel(context) {
                                    const row = scenarioRows[context.dataIndex];
                                    return [`Change: ${number(row.change)} tons (${number(row.percent)}%)`, row.warning];
                                }
                            }
                        }
                    }
                }
            });
            state.extraCharts.push(chart);
        }
    }

    function updateAnalysisForm(form) {
        const values = Object.fromEntries(new FormData(form).entries());
        if (form.dataset.analysisForm === "statistics") {
            const invalid = values.percentiles.split(",").some((part) => {
                const value = Number(part.trim());
                return !Number.isFinite(value) || value < 0 || value > 100;
            });
            if (invalid) {
                notify("Percentiles must be comma-separated numbers from 0 to 100.", true);
                return;
            }
            state.stats = values;
        } else if (form.dataset.analysisForm === "compare") {
            state.compare = values;
        } else if (form.dataset.analysisForm === "impact") {
            state.impact = values;
        } else if (form.dataset.analysisForm === "predict") {
            state.model = values.model;
            const record = {
                previousCo2: Number(values.previousCo2),
                gross: Number(values.gross), heatInput: Number(values.heatInput),
                operatingTime: Number(values.operatingTime), fuel: values.fuel,
                hasControls: values.controls === "Yes"
            };
            const prediction = modelPrediction(record, state.model);
            renderActive();
            const output = $("#predictionResult");
            output.hidden = false;
            output.textContent = `${modelInfo[state.model].name}: estimated demo CO₂ = ${number(prediction)} short tons. This is a frontend illustration, not a real trained-model prediction.`;
            return;
        } else if (form.dataset.analysisForm === "sensitivity") {
            const min = Number(values.min);
            const max = Number(values.max);
            const step = Number(values.step);
            const percent = Number(values.percent);
            if (values.mode === "range" && (!Number.isFinite(min) || !Number.isFinite(max) || min > max || !Number.isFinite(step) || step <= 0)) {
                notify("Enter a valid sensitivity range with a positive step and minimum no greater than maximum.", true);
                return;
            }
            if (values.mode === "percent" && (!Number.isFinite(percent) || percent <= 0 || percent > 100)) {
                notify("Sensitivity percent change must be greater than 0 and no more than 100.", true);
                return;
            }
            state.model = values.model;
            state.scenario = { ...values };
        } else if (form.dataset.analysisForm === "chart") {
            state.chartOptions = values;
        }
        renderActive();
    }

    function bindEvents() {
        filterForm.addEventListener("submit", (event) => {
            event.preventDefault();
            applyFilters();
        });
        $("#analysisApplyFilters").addEventListener("click", () => applyFilters());
        $("#analysisResetFilters").addEventListener("click", () => {
            filterForm.reset();
            $("#analysisDataset").selectedIndex = 0;
            //$("#analysisDataset").value = "campd-demo";
            ["fromYear", "toYear", "state", "facility", "unit", "fuel", "unitType", "control", "program"].forEach((name) => {
                filterForm.elements.namedItem(name).value = "";
            });
            $("#analysisMinOperating").value = "";
            $("#analysisMinGross").value = "";
            refreshFilterOptions();
            applyFilters();
        });
        $("#analysisDataset").addEventListener("change", refreshFilterOptions);
        $("#analysisSaveCurrent").addEventListener("click", () => {
            const name = prompt("Name this saved demo analysis:");
            if (!name || !name.trim()) return;
            const saved = getSavedAnalyses();
            const item = {
                id: `${Date.now()}`, name: name.trim(), savedAt: new Date().toISOString(),
                filters: currentFilters(),
                configuration: {
                    tab: state.tab,
                    stats: { ...state.stats },
                    compare: { ...state.compare },
                    impact: { ...state.impact },
                    model: state.model,
                    scenario: { ...state.scenario },
                    chartOptions: { ...state.chartOptions }
                },
                resultSnapshot: normalizeForJson(state.lastResult)
            };
            try {
                localStorage.setItem("epaData.demoSavedAnalyses", JSON.stringify([...saved, item]));
                refreshSavedSelect();
                savedSelect.value = item.id;
                notify(`Saved "${item.name}" in this browser.`);
            } catch (error) {
                notify(`Could not save this analysis in the browser: ${error.message}`, true);
            }
        });
        $("#analysisLoadSaved").addEventListener("click", () => {
            const item = getSavedAnalyses().find((saved) => saved.id === savedSelect.value);
            if (!item) {
                notify("Choose a saved analysis to load.", true);
                return;
            }
            if (!item.filters || typeof item.filters !== "object") {
                notify("This saved analysis has invalid filter data.", true);
                return;
            }
            const configuration = item.configuration || {};
            if (["overview", "statistics", "compare", "impact", "models", "scenarios", "charts"].includes(configuration.tab)) {
                state.tab = configuration.tab;
            }
            if (configuration.stats && numericFields[configuration.stats.variable]) {
                state.stats = { ...state.stats, ...configuration.stats };
            }
            if (configuration.compare) state.compare = { ...state.compare, ...configuration.compare };
            if (configuration.impact) state.impact = { ...state.impact, ...configuration.impact };
            if (Object.prototype.hasOwnProperty.call(modelInfo, configuration.model)) state.model = configuration.model;
            if (configuration.scenario) state.scenario = { ...state.scenario, ...configuration.scenario };
            if (configuration.chartOptions) state.chartOptions = { ...state.chartOptions, ...configuration.chartOptions };
            document.querySelectorAll("[data-analysis-tab]").forEach((tab) =>
                tab.classList.toggle("active", tab.dataset.analysisTab === state.tab)
            );
            Object.entries(item.filters).forEach(([key, value]) => {
                const input = filterForm.elements.namedItem(key);
                if (input) input.value = value;
            });
            refreshFilterOptions();
            Object.entries(item.filters).forEach(([key, value]) => {
                const input = filterForm.elements.namedItem(key);
                if (input) input.value = value;
            });
            applyFilters();
            notify(`Loaded "${item.name}".`);
        });
        $("#analysisSaveCurrent").insertAdjacentHTML("afterend", `<button type="button" id="analysisDeleteSaved" class="secondary-button">Delete saved</button>`);
        $("#analysisDeleteSaved").addEventListener("click", () => {
            const saved = getSavedAnalyses();
            const remaining = saved.filter((item) => item.id !== savedSelect.value);
            if (remaining.length === saved.length) {
                notify("Choose a saved analysis to delete.", true);
                return;
            }
            try {
                localStorage.setItem("epaData.demoSavedAnalyses", JSON.stringify(remaining));
                refreshSavedSelect();
                notify("Deleted the saved analysis from this browser.");
            } catch (error) {
                notify(`Could not delete the saved analysis: ${error.message}`, true);
            }
        });
        document.querySelectorAll("[data-analysis-tab]").forEach((button) => {
            button.addEventListener("click", () => {
                state.tab = button.dataset.analysisTab;
                document.querySelectorAll("[data-analysis-tab]").forEach((tab) => tab.classList.toggle("active", tab === button));
                renderActive();
            });
        });
        content.addEventListener("submit", (event) => {
            const form = event.target.closest("[data-analysis-form]");
            if (!form) return;
            event.preventDefault();
            updateAnalysisForm(form);
        });
        content.addEventListener("click", (event) => {
            const exportButton = event.target.closest("[data-export]");
            if (exportButton) exportResult(exportButton.dataset.export, exportButton.dataset.chartId);
            if (event.target.closest('[data-action="choose-impact-factors"]')) {
                $("#impactFactorFile", content).click();
                return;
            }
            if (event.target.closest('[data-action="reset-impact-factors"]')) {
                factors = demoFactors;
                usingUploadedFactors = false;
                renderActive();
                notify("Restored the illustrative demo TRACI factors.");
                return;
            }
            if (event.target.closest('[data-action="download-impact-template"]')) {
                download(
                    "traci-factors-template.csv",
                    "pollutant,medium,category,version,value,unit\r\nco2,air,Global warming,TRACI 2.2,1,kg CO2-eq/kg CO2\r\nso2,air,Acidification,TRACI 2.2,1,kg SO2-eq/kg SO2\r\nnox,air,Eutrophication,TRACI 2.2,0.13,kg N-eq/kg NOx\r\n",
                    "text/csv"
                );
                return;
            }
            if (event.target.closest('[data-action="train-demo"]')) {
                state.demoTrained = true;
                renderActive();
            }
        });
        content.addEventListener("change", (event) => {
            const impactForm = event.target.closest('[data-analysis-form="impact"]');
            if (impactForm && event.target.tagName === "SELECT") {
                updateAnalysisForm(impactForm);
                return;
            }

            if (event.target.id !== "impactFactorFile") return;
            const [file] = event.target.files;
            event.target.value = "";
            if (file) loadImpactFactorsExcel(file);
        });
    }

    init();

    window.addEventListener("epa:viewchange", (event) => {
        if (event.detail === "analysis") {
            applyFilters(false);
        }
    });
})();
