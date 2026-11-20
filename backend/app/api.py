# Import Dependencies
from flask import Blueprint, jsonify, request
from sqlalchemy.exc import IntegrityError
from . import dbManagement as manage
from . import services as serv
from . import tables as table
from . import camApi as cam
from pathlib import Path
import pandas as pd
import numpy as np
import time
import uuid
import json

api = Blueprint("api", __name__)

# Upload Query Setup
pending = {}
timeout = 30*60
retrieveCnt = 0

def cleanupPending():
    now = time.time()
    # Check Pending for Expired Queries
    expiredId = [upId for upId, upload in pending.items() if now - upload["start"] > timeout]
    # Clean Expired Uploads
    for id in expiredId:
        del pending[id]

@api.get("/health")
def health():
    return jsonify({"status": "ok"})

@api.post("/upload")
def upload():
    # Clean Pending
    cleanupPending()
    manage.sessionEnd()

    # Check File Has Been Uploaded
    file = request.files.get("file")
    notes = request.form.get("notes")
    if not file or not file.filename:
        return jsonify({"error": "Not CSV or Excel File"})

    # Check Metadata Has Been Passed
    name = request.form.get("name")
    if not name:
        return jsonify({"error": "Name is Required"})

    # Create Default Server: Upload Instance
    service = serv.Upload()

    # Confirm Correct Fily Type
    if not service.inputFormat(file.filename): return jsonify({"error": "Not CSV or Excel File"})
    # Read Corresponding File Type
    data = None
    try:
        if service.type == 'csv':
            data = pd.read_csv(file)
        else:
            data = pd.read_excel(file)
    except pd.errors.EmptyDataError:
        return jsonify({"error": "Empty File Given"})

    # Validate Columns
    if not service.columnCheck(data): return jsonify({"error": "Incorrect Columns"})

    # Begin Bucketing Rows
    for item in data.itertuples():
        # Duplicate Check
        if not service.duplicateCheck(item): continue
        # Issue Check Will Bucket item
        service.reportCheck(item)
    # Store Bucketed Data in Cache for Finish
    reports = service.getReports()
    duplicates = service.getDuplicates()
    response = reports | duplicates
    upid = str(uuid.uuid4())
    pending[upid] = {"start": time.time(), "filename": file.filename, "notes": notes, "name": name,"data": response}

    # Return Report Information
    report = response.copy()
    report["Indexes"] = list(report["Indexes"])
    return jsonify({"uploadID": upid} | report)

@api.post("/finishUpload")
def upRespond():
    # Clean Pending
    cleanupPending()

    # Two Checkboxes As Input, Get Both Booleans
    pushAccept = 'push' in request.form
    pushQuestion = 'question' in request.form

    # Pull Data Out of Pending
    upid = request.form.get("uploadID")
    if upid is None:
        return jsonify({"error": "Request Has Expired"})
    stored = pending.pop(upid, None)
    if stored is None:
        return jsonify({"error": "Bad Storage Request"})

    # If not Accepted, Return 
    if not pushAccept:
        return jsonify({"message": "Changes Reverted"})
    
    # Retrieve Needed Information
    data = stored['data']
    # Metadata
    years = set()
    raw = len(data["Indexes"]) + len(data["Valid"]["items"]) + len(data["Invalid"]["items"]) + len(data["Warning"]["items"])
    accepted = len(data["Valid"]["items"])
    dropped = 0

    # Flush All Accepted Items
    for item in data["Valid"]["items"]:
        if manage.createRecord(item, stored['name']):
            years.add(getattr(item, 'Year'))
        else:
            # Append To Dropped Report
            dropped += 1
            accepted -= 1
            continue

    # Check if Questionable was Pushed
    if pushQuestion:
        # Push All Questionable Records
        accepted += len(data["Warning"]["items"])
        for item in data["Warning"]["items"]:
            if manage.createRecord(item, stored['name']):
                years.add(getattr(item, 'Year'))
            else:
                # Append To Dropped Report
                dropped += 1
                accepted -= 1
                continue
    # Gather Dataset Attributes
    attributes = [stored['name'], 'upload', json.dumps(list(years)), stored['filename'], raw, 
                  accepted, stored['notes']]
    # Push To Database and Return *Dataset Push Commits Chenges*
    try:
        manage.createDataset(attributes)
    except Exception:
         # Likely Name Error, Rollback and Push JSON Error
         manage.sessionEnd()
         return jsonify({"error": "Try a Different Name (Name Must Be Unique)"})
    return jsonify({"message": "Changes Pushed", "rows": accepted, "dropped": dropped})

@api.get("/facilityVisualize")
def getFacilityData():
    visualizedData = ["facility_name", "facility_id", "state", "unit_id", "primary_fuel", "co2", "so2", "year"]
    # Refresh with Every Record
    facilities = manage.search()
    relevant = [facility[x] for facility in facilities for x in visualizedData]
    # Group Relevant into Eights
    i = 0
    ret = []
    while i < len(relevant):
        ret.append(relevant[i:i+8])
        i += 8
    return jsonify({"items": ret})

# Database Basic Search Endpoint
@api.post("/searchData")
def getBasicData():
    condition = dict()
    search = None

    condition["target"] = request.args.get("value")
    # Conduct default search if given
    if "d" in request.args:
        search = manage.search(conditions=condition)
    else:
        # If Not Default Build Condition.field
        defa = ["facility_id", "facility_name", "state", "county", "latitude", "key", "longitude", 
               "category", "unit_id", "type", "primary_fuel", "secondary_fuel", "operating_date", 
               "retirement_date", "year", "operating_time", "gross", "steam_load", "heat_input", "co2",
              "so2", "nox", "so2_control", "nox_control", "pm", "program_code", "source"]
        # Subtract Explicit Filters
        filters = json.loads(request.args.get('exempt')) if 'exempt' in request.args else []
        condition['fields'] = list(set(defa) - set(filters))

        # Search Using Given Restrictions
        search = manage.search(conditions=condition)

    # Sort Search if Present
    if "sortBy" in request.args:
        # d and t will be strictly enforced in front end
        t = json.loads(request.args.get("sortBy"))
        d = request.args.get("direction")
        search = sortBy(search, t, d=='top')

    # Turn search to javascript readable
    search = [dict(x) for x in search]
    return jsonify({"items": search, "distinct": distinct(search)})

# Search Making Use of All Filters
@api.post('/searchAdvanced')
def advancedGetData():
    # Frontend Passes Exact Form; Pass Back Results + Distinct Rows for Dropdowns-Maybe Sort Implementation
    filter = request.form.get("conditions")
    try:
        filter = json.loads(filter) if filter else {}
    except Exception:
        return jsonify({"error": "Filters Have Incorrect Format"})
    search = [dict(x) for x in manage.search(filters=filter)]

    if "sortBy" in request.form:
        t = json.loads(request.form.get("sortBy"))
        d = request.form.get("direction")
        search = sortBy(search, t, d=='top')
    return jsonify({"items": search, "distinct": distinct(search)})

# Dataset Retrieval
@api.post('/searchDatasets')
def dataSearch():
    search = [dict(x) for x in manage.datasetSearch(request.form.get("value"))]
    if "sortBy" in request.form:
        t = json.loads(request.form.get("sortBy"))
        d = request.form.get("direction")
        search = sortBy(search, t, d=='top')
    return jsonify({"items": search, "distinct": distinct(search)})

def sortBy(items, targets, r=False):
    # items format: [item{}, item{}] where item includes args targets
    return sorted(items, key=lambda x: tuple(x[key] for key in targets), reverse=r)

def distinct(items):
    # Given a list of dictionaries, create a dictionary {key: [uniqueValues]}
    ret = {}
    for item in items:
        for k, v in item.items():
            if k not in ret:
                ret[k] = set()
            try:
                ret[k].add(v)
            except:
                continue
    # Javascript Can't Accept set() so turn all Values to Lists
    for k, v in ret.items():
        ret[k] = list(v)
    return ret

# EPA Retrieval Endpoints (Download and Retrieval)
@api.post('/epa')
def retrieveByState():
    # Upload Needs to Cleanup
    global retrieveCnt
    cleanupPending()
    manage.sessionEnd()

    amount = 50
    if 'amount' in request.form:
        amount = request.form.get('amount')
    # Default Retrieve 50 Records

    # Build List using From and To
    start = request.args.get('from', type=int)
    end = request.args.get('to', type=int)
    years = list(range(start, end+1))
    years = '|'.join(map(str, years))

    # Add Misc. Arguments to Retrieval if They Exists
    attr = {}
    attr["facilityId"] = request.args.get('facility', None)
    attr["unitFuelType"] = request.args.get('fuel', None)
    attr["unitType"] = request.args.get('unit', None)

    # Retrieve Other Arguments for camAPI Pass
    attr = {"page": 1, "perPage": amount, "year": years, "stateCode": request.args.get('state'), "period": "annual"} | attr
    try:
        retrieval = cam.retrEmission(attr)
    except Exception as e:
        print(e)
        return jsonify({"error": str(e)})

    # If Retrieval Is Successful, Prepare Data for Upload Report and 2nd Pass
    data = json.loads(retrieval.text[9:-1])
    
    # Write Data into Pandas Dataframe and Map Default Names
    df = pd.DataFrame(data)
    df = df.drop(columns=['unitId'])
    columnNames = ["State", "Facility Name", "Facility ID", "Unit ID", "Associated Stacks", "Year", "Operating Time Count",
                     "Sum of the Operating Time", "Gross Load (MWh)", "Steam Load (1000 lb)", "SO2 Mass (short tons)",
                    "SO2 Rate (lbs/mmBtu)", "CO2 Mass (short tons)", "CO2 Rate (short tons/mmBtu)", "NOx Mass (short tons)",
                    "NOx Rate (lbs/mmBtu)", "Heat Input (mmBtu)", "Primary Fuel Type", "Secondary Fuel Type", "Unit Type",
                    "SO2 controls", "NOx Controls", "PM controls", "Hg controls", "Program Code"]
    df = df.set_axis(columnNames, axis=1)

    # Begin Bucketing Rows
    service = serv.Upload()
    for item in df.itertuples():
        # Duplicate Check
        if not service.duplicateCheck(item): continue
        # Issue Check Will Bucket item
        service.reportCheck(item)
    # Store Bucketed Data in Cache for Finish
    reports = service.getReports()
    duplicates = service.getDuplicates()
    response = reports | duplicates
    upid = str(uuid.uuid4())
    pending[upid] = {"start": time.time(), "filename": f'retreival{retrieveCnt}', "notes": f'The {retrieveCnt+1}th CAM Api Retrieval', "name": f'retreival{retrieveCnt}',"data": response}
    retrieveCnt += 1

    # Return Report Information
    report = response.copy()
    report["Indexes"] = list(report["Indexes"])
    return jsonify({"uploadID": upid} | report)

# Dataset Record Retrieval (every Annual Record a Dataset Added, for CSV Download)
@api.post('/datasetRecords')
def datasetRecords():
    name = request.form.get("name")
    if not name:
        return jsonify({"error": "Dataset Name is Required"})
    return jsonify({"items": [dict(x) for x in manage.retrRecords(name)]})

@api.post('/secondRetrieve')
def retrieveUpload():
    ### Exact Same Format as Other Upload
    # Clean Pending
    cleanupPending()

    # Two Checkboxes As Input, Get Both Booleans
    pushAccept = 'push' in request.form
    pushQuestion = 'question' in request.form

    # Pull Data Out of Pending
    upid = request.form.get("uploadID")
    if upid is None:
        return jsonify({"error": "Request Has Expired"})
    stored = pending.pop(upid, None)
    if stored is None:
        return jsonify({"error": "Bad Storage Request"})

    # If not Accepted, Return 
    if not pushAccept:
        return jsonify({"message": "Changes Reverted"})
    
    # Retrieve Needed Information
    data = stored['data']
    # Metadata
    years = set()
    raw = len(data["Indexes"]) + len(data["Valid"]["items"]) + len(data["Invalid"]["items"]) + len(data["Warning"]["items"])
    accepted = len(data["Valid"]["items"])
    dropped = 0

    # Flush All Accepted Items
    for item in data["Valid"]["items"]:
        if manage.createRecord(item, stored['name']):
            years.add(getattr(item, 'Year'))
        else:
            # Append To Dropped Report
            dropped += 1
            accepted -= 1
            continue

    # Check if Questionable was Pushed
    if pushQuestion:
        # Push All Questionable Records
        accepted += len(data["Warning"]["items"])
        for item in data["Warning"]["items"]:
            if manage.createRecord(item, stored['name']):
                years.add(getattr(item, 'Year'))
            else:
                # Append To Dropped Report
                dropped += 1
                accepted -= 1
                continue
    # Gather Dataset Attributes
    attributes = [stored['name'], 'api', json.dumps(list(years)), stored['filename'], raw, 
                    accepted, stored['notes']]
    # Push To Database and Return *Dataset Push Commits Chenges*
    try:
        manage.createDataset(attributes)
    except Exception:
            # Likely Name Error, Rollback and Push JSON Error
            manage.sessionEnd()
            return jsonify({"error": "Try a Different Name (Name Must Be Unique)"})
    return jsonify({"message": "Changes Pushed", "rows": accepted, "dropped": dropped})

# phase 2 work
@api.post('/traciUpload')
def traciImport():
    file = request.files.get("file")
    if not file or not file.filename:
        return jsonify({"error": "Not Excel File"})

    # read file into a dataframe, return error if unsuccessful
    try:
        df = pd.read_excel(file, sheet_name='Substances')
        name = pd.read_excel(file, sheet_name=0, header=None).iloc[0, 0]
    except Exception:
        return jsonify({"error": "Not Excel File"})
    # grab SO2, CO2, and NOx from uploaded file and push to database; map to corresponding chemicals
    if(manage.importTraci('SO2', 'SULFUR DIOXIDE', name, df)):
        if(manage.importTraci('CO2', 'CARBON DIOXIDE', name, df)):
            if(manage.importTraci('NOx', 'NITROGEN OXIDES', name, df)):
                # push changes and return a string to frontend
                manage.sessionFin()
                return jsonify({'status': 200})
            # roll back on all fails
            manage.sessionEnd()
            return jsonify({'error': 'Issues Detected in the NOx Row'})
        manage.sessionEnd()
        return jsonify({'error': 'Issues Detected in the CO2 Row'})
    manage.sessionEnd()
    return jsonify({'error': 'Issues Detected in the SO2 Row'})


@api.get('/traci/factors')
def getAllFactors():
    return jsonify({'items': [{"pollutant": f.mapping.lower(), "medium": f.medium, "category": f.category, "version": f.version, "value": f.CF, "unit": f.unit} for f in manage.getFactors()]})

@api.get('/traci/factors/<ver>')
def getVerCategories(ver):
    # returns a list of the version's categories, mediums, and pollutents
    return jsonify({'items': [{"pollutant": f.mapping.lower(), "medium": f.medium, "category": f.category, "version": f.version, "value": f.CF, "unit": f.unit} for f in manage.getFactors(ver)]})

@api.get('/traci/factors/<ver>/<chem>')
def getCategories(ver, chem):
    # returns a list of a given chemicals categories--by version--
    chems = manage.getFactors(ver, chem)
    cats = set()

    for c in chems:
        cats.add(c.category)
    return jsonify({'items': list(cats)})

@api.get('/analysis/records')
def getRecords():
    mappings = {'facility_name': 'facility', 'facility_id': 'facilityId', 'unit_id': 'unit',
                 'primary_fuel':'fuel', 'type': 'unitType', 'program_code': 'program', 'heat_input': 'heatInput',
                 'operating_time': 'operatingTime'}

    # iterate through all lines to build return list
    ret = []
    for i, r in enumerate(manage.getAllT()):
        d = dict(r)
        ret.append({mappings.get(x, x): d[x] for x in d})
        ret[-1]['unit'] = f"{d['facility_id']}-{d['unit_id']}"

        # aggregate controls and insert hasControls bool
        parts = [d[k] for k in ('so2_control','nox_control','pm') if d[k]]
        ret[-1]['controls'] = ", ".join(parts) if parts else "None"
        ret[-1]['hasControls'] = bool(parts)
        del(ret[-1]['pm'])
        del(ret[-1]['so2_control'])
        del(ret[-1]['nox_control'])

    # order isn't set, after ret is built go back through and append previous year emission data
    lookup = {(r['facilityId'], r['unit'], r['year']): r for r in ret}
    for r in ret:
        p = lookup.get((r['facilityId'], r['unit'], r['year']-1), None)
        if p is None: continue
        r['previousCo2'] = p['co2']
        r['previousSo2'] = p['so2']
        r['previousNox'] = p['nox']
    return jsonify({'items': ret})


@api.post('/models/train')
def train3():
    try:
        # get records for model inputs
        unpacked = getRecords().json['items']

        # train all 3, stored in different object for easy predictions
        reg = serv.Predictions(unpacked)
        ran = serv.Predictions(unpacked)
        meanC = serv.Predictions(unpacked)

        # store all 3 in database and items for return all 3s metadata
        m0 = reg.train('reg')
        m1 = ran.train('ran')
        m2 = meanC.meanBase()
        ret = [m0, m1, m2]
        for model in ret:
            manage.pushModel(model)
        return jsonify({'items': ret})
    except Exception as e:
        return jsonify({'error': str(e)})

@api.get('/models')
def getM():
    # return the same as train but without the training itself
    models = manage.getModels(3)

    return jsonify({'items': [
        {
            'id': m.id,
            'key': m.key,
            'target': m.target,
            'features': m.features,
            'parameters': m.parameters,
            'metrics': m.metrics,
            'residuals': m.residuals,
            'ranges': m.ranges,
            'trainPeriod': m.trainPeriod,
            'testPeriod': m.testPeriod,
            'trainCount': m.trainCount,
            'testCount': m.testCount,
            'trainedAt': m.trainedAt.isoformat(),
            'path': m.path
        }
        for m in models
    ]})

def loadModel(key):
    # grab the most recent model of type key in database
    row = manage.getModel(key)
    if row is None:
        return None
    model = serv.Predictions()
    model.load(row)
    return model

def runModel(key, records):
    model = loadModel(key)
    if model is None:
        return None

    # mean borrows linear ranges for illustrative purposes
    ranges = model.ranges
    if not ranges:
        ref = manage.getModel('linear')
        ranges = ref.ranges if ref and ref.ranges else {}
    return [{'prediction': p} | f for p, f in zip(model.predict(records), model.check(records, ranges))]

@api.post('/predict')
def predictCo2():
    # post input validation
    key = request.form.get("model")
    if key not in ('mean', 'linear', 'rf'):
        return jsonify({"error": "Model Must Be mean, linear, or rf"})
    try:
        records = json.loads(request.form.get("records"))
    except Exception:
        return jsonify({"error": "Records Have Incorrect Format"})
    if not isinstance(records, list) or not records:
        return jsonify({"error": "Records Must Be a List"})

    try:
        items = runModel(key, records)
    except Exception as e:
        return jsonify({"error": str(e)})
    if items is None:
        return jsonify({"error": "Train the Models First"})
    return jsonify({'items': items, 'model': key})

@api.post('/sensitivity/oat')
def predictSteps():
    # initialize values
    try:
        key = request.form.get("model")
        record = json.loads(request.form.get("baseline"))
        targ = request.form.get("feature")
        mode = request.form.get("mode")
    except Exception:
        return jsonify({"error": "You Have Missing/Faulty Arguments"})

    # input validation
    keys = ['mean', 'rf', 'linear']
    if key not in keys:
        return jsonify({"error": "Key Must be a Type of Model!"})
    features = ['gross', 'heatInput', 'operatingTime', 'previousCo2', 'previousSo2', 'previousNox']
    if targ not in features:
        return jsonify({"error": "Feature Must Be One of The 6 Allowed! (gross, heat, opTime, preCo2, preSo2, and preNox)"})
    if not isinstance(record.get(targ), (int, float)): return jsonify({"error": "Baseline Has No Value For That Feature"})

    # split logic by mode
    if mode == 'percent':
        try:
            # target feature changed +- by given value
            val = float(request.form.get("percent"))
            records = [{**record, targ: record[targ] * p} for p in [1-(val / 100), 1, 1+(val / 100)]]
            items = runModel(key, records)
        except Exception as e:
            return jsonify({"error": str(e)})
    else:
        try:
            # validate step entries
            step = float(request.form.get("step"))
            hi, lo = float(request.form.get("max")), float(request.form.get("min"))
            if step <= 0 or lo > hi:
                return jsonify({"error": "Your Arguments Are Invalid For Mode: Step (likely step is less than 1 or your min and max are swapped)"})
            if (hi - lo) / step > 500: return jsonify({"error": "Too Many Points, Increase Step"})

            # record building
            nums = [float(x) for x in np.arange(lo, hi + step / 2, step)]
            # add baseline if not in range()
            if record[targ] not in nums:
                nums.append(record[targ])
            nums = sorted(nums)
            records = [{**record, targ: x} for x in nums]
            items = runModel(key, records)
        except Exception as e:
            return jsonify({"error": str(e)})
    # return
    if items is None:
        return jsonify({"error": "Train the Models First"})

    for r, i in zip(records, items): i['input'] = r[targ]; i['baseline'] = r[targ] == record[targ]
    return jsonify({'items': items, 'model': key})

@api.post('/sensitivity/scenarios')
def _6step():
    # input validation/initialization
    try:
        record = json.loads(request.form.get("baseline"))
        key = request.form.get("model")
    except Exception:
        return jsonify({"error": "An Input is Missing or Baseline is Invalid Format"})
    keys = ['mean', 'rf', 'linear']
    if key not in keys:
        return jsonify({"error": "Key Must be a Type of Model!"})

    # create records from baseline
    records = [
        record,
        {**record, 'gross': record['gross']*1.1 if record.get('gross') is not None else None},
        {**record, 'heatInput': record['heatInput']*0.95 if record.get('heatInput') is not None else None},
        {**record, 'fuel': 'Coal' if record.get('fuel') == 'Pipeline Natural Gas' else 'Pipeline Natural Gas'},
        {**record, 'hasControls': not record.get('hasControls')},
        {**record, 'gross': record['gross']*0.9 if record.get('gross') is not None else None, 'heatInput': record['heatInput']*0.9 if record.get('heatInput') is not None else None, 'fuel': 'Pipeline Natural Gas', 'hasControls': True}
    ]
    try:
        items = runModel(key, records)
    except Exception as e: return jsonify({"error": str(e)})
    if items is None:
        return jsonify({"error": "Train the Models First"})

    baselinePrediction = items[0]['prediction']
    scenerios = ["Baseline", "Gross load +10%", "Heat input −5%", "Fuel changed to natural gas", "Controls changed", "Combined high-efficiency"]
    for i, scenerio in zip(items, scenerios):
        predicted = i['prediction']
        change = predicted - baselinePrediction

        i['predicted'] = predicted
        i['scenario'] = scenerio
        i['change'] = change
        i['percent'] = (
            (change / baselinePrediction) * 100
            if baselinePrediction != 0 else None
        )
    return jsonify({'items': items, 'model': key})