import io

from backend.app import create_app


COLUMNS = [
    "State",
    "Facility Name",
    "Facility ID",
    "Unit ID",
    "Associated Stacks",
    "Year",
    "Operating Time Count",
    "Sum of the Operating Time",
    "Gross Load (MWh)",
    "Steam Load (1000 lb)",
    "SO2 Mass (short tons)",
    "SO2 Rate (lbs/mmBtu)",
    "CO2 Mass (short tons)",
    "CO2 Rate (short tons/mmBtu)",
    "NOx Mass (short tons)",
    "NOx Rate (lbs/mmBtu)",
    "Heat Input (mmBtu)",
    "Primary Fuel Type",
    "Secondary Fuel Type",
    "Unit Type",
    "SO2 Controls",
    "NOx Controls",
    "PM Controls",
    "Hg Controls",
    "Program Code",
]
ROW = [
    "KY",
    "North Plant",
    "123",
    "1",
    "",
    "2023",
    "8000",
    "8000",
    "100",
    "0",
    "1.5",
    "0.01",
    "12.5",
    "0.02",
    "0.5",
    "0.01",
    "120",
    "Coal",
    "",
    "Boiler",
    "",
    "",
    "",
    "",
    "ARP",
]
CSV = ",".join(COLUMNS) + "\n" + ",".join(ROW) + "\n"


def test_upload_preview_annual_emissions_csv():
    app = create_app({"TESTING": True, "SQLALCHEMY_DATABASE_URI": "sqlite:///:memory:"})
    response = app.test_client().post(
        "/api/upload",
        data={
            "name": "Test dataset",
            "notes": "",
            "file": (io.BytesIO(CSV.encode()), "sample.csv"),
        },
        content_type="multipart/form-data",
    )
    assert response.status_code == 200
    assert "uploadID" in response.json
    assert len(response.json["Valid"]["items"]) == 1


def test_rejects_missing_columns():
    app = create_app({"TESTING": True, "SQLALCHEMY_DATABASE_URI": "sqlite:///:memory:"})
    response = app.test_client().post(
        "/api/upload",
        data={
            "name": "Test dataset",
            "file": (io.BytesIO(b"facility_id\n123\n"), "sample.csv"),
        },
        content_type="multipart/form-data",
    )
    assert response.status_code == 200
    assert response.json == {"error": "Incorrect Columns"}
