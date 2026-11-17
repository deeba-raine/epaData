# Import Dependencies
from collections import namedtuple
import pandas as pd
import numpy as np
import joblib
from pathlib import Path
import uuid
from sklearn import datasets, model_selection
from sklearn.metrics import mean_absolute_error, root_mean_squared_error, r2_score
from sklearn.preprocessing import OneHotEncoder
from sklearn.impute import SimpleImputer
from sklearn.compose import ColumnTransformer
from sklearn.pipeline import make_pipeline
from sklearn.linear_model import LinearRegression
from sklearn.ensemble import RandomForestRegressor
import json

# Upload Class for Upload Services
class Upload:
    def __init__(self, bad=None, question=None):
        # Set Defaults
        self.reject = ['State', '_2', '_3', '_4', 'Year', '_7', '_8', '_18', '_20', '_25']
        self.suspicious = ['_9', '_17', '_13', '_11', '_15']

        # Change if Provided
        if bad is not None:
            self.reject = bad
        if question is not None:
            self.suspicious = question

        # More Defaults
        self.originals = set()
        self.duplicates = set()
        self.rejectedReport = {'items': []}
        self.questionableReport = {'items': []}
        self.accepted = {'items': []}

        # Store Extension for File Check
        self.type = None

        # Default to Expected Columns - Store For Checks/Validation
        self.columns = ["State","Facility Name","Facility ID","Unit ID","Associated Stacks","Year",
                "Operating Time Count","Sum of the Operating Time","Gross Load (MWh)",
                "Steam Load (1000 lb)","SO2 Mass (short tons)","SO2 Rate (lbs/mmBtu)",
                "CO2 Mass (short tons)","CO2 Rate (short tons/mmBtu)","NOx Mass (short tons)",
                "NOx Rate (lbs/mmBtu)","Heat Input (mmBtu)","Primary Fuel Type","Secondary Fuel Type",
                "Unit Type","SO2 Controls","NOx Controls","PM Controls","Hg Controls","Program Code"]
        return

    def changeCheck(self, values: list[str]):
        # Change the Validated Columns
        self.columns = values
        return

    # File Validation Functions
    def inputFormat(self, fileName: str) -> bool:
        # Check File Extension
        if fileName.lower()[-4:] == '.csv':
            self.type = 'csv'
            return True
        if fileName.lower()[-5:] == '.xlsx':
            self.type = 'excel'
            return True
        # Return False if Neither .csv or .xlsx
        return False

    def columnCheck(self, data: pd.DataFrame) -> bool:
        # Ensure Dataframe Columns Match Upload Column Constraint
        if list(data.columns) == self.columns:
            return True
        return False

    def duplicateCheck(self, item: tuple) -> bool:
        check = tuple([getattr(item, x) for x in ['_3', '_4', 'Year']])
        if check in self.originals:
            self.duplicates.add(getattr(item, 'Index'))
            return False
        self.originals.add(check)
        return True

    def reportCheck(self, item: tuple) -> bool:
        # Clean Data
        item = self.clean(item)

        # Validate Numeric Data
        dataValidation = self.infoCheck(item)
        reqValidation = [dataValidation[x] for x in self.reject if x in dataValidation]
        valid = sum(1 for x in reqValidation if not x) == 1
        if valid:
            self.rejectedReport["items"].append(item)
            return False
        reqValidation = [dataValidation[x] for x in self.suspicious if x in dataValidation]
        valid = sum(1 for x in reqValidation if not x) == 1
        if valid:
            self.questionableReport["items"].append(item)
            return False

        # Validate Missing Columns
        requiredInfo = [getattr(item, x) for x in self.reject]
        if any(pd.isna(x) for x in requiredInfo):
            # item is Missing Needed Info/Store and Continue
            self.rejectedReport["items"].append(item)
            return False

        requiredInfo = [getattr(item, x) for x in self.suspicious]
        if any(pd.isna(x) for x in requiredInfo):
            # item is Missing Useful Info/Store and Continue
            self.questionableReport["items"].append(item)
            return False
        # Passed Both Checks
        self.accepted["items"].append(item)
        return True

    # Get Methods to Obtain Metadata Stored
    def getDuplicates(self) -> dict:
        return {"Indexes": list(self.duplicates)}

    def getReports(self) -> dict:
        response = {"Invalid": self.rejectedReport, "Warning": self.questionableReport, "Valid": self.accepted}
        return response

    def getType(self) -> dict:
        return {'type': '' if self.type is None else self.type}

    # NaN to None for Jsonification
    def clean(self, item: namedtuple, header=None) -> namedtuple:
        return item._replace(**{
        field: None if pd.isna(value) else value
        for field, value in zip(item._fields, item)
        })

    # Validate Numeric Values are Valid Inputs
    def infoCheck(self, item: tuple) -> dict:
        ret = []
        fields = ['_3', 'Year', '_7', '_8', '_9', '_10', '_11', '_12', '_13', '_14', '_15', '_16', '_17']
        for f in fields:
            # Skip if None
            check = getattr(item, f, None)
            if check is None:
                ret.append(True)
                continue
            # Non-Numeric Check
            if not isinstance(check, (int, float, complex)):
                # Build List of Booleans
                ret.append(False)
                continue
            # Negative Check
            if not check >= 0:
                ret.append(False)
                continue
            ret.append(True)
        # Return Dictionary
        return dict(zip(fields, ret))

class Predictions:
    def __init__(self, records: list=None):
        self.pipeline = None
        self.features = None
        self.ranges = None
        self.mean = None

        # if passed a list of records [dict]; create and store dataframe based off it
        if records is not None:
            self.df = pd.DataFrame(records).sort_values(by="year").drop_duplicates(['unit', 'year'])

    def trainingSample(self) -> pd.DataFrame:
        ret = self.df.copy()
        ret = ret[['gross', 'heatInput', 'operatingTime', 'fuel', 'unitType', 'state', 'hasControls', 'previousCo2', 'previousSo2',
                'previousNox', 'co2', 'so2', 'nox', 'year', 'unit']]
        # drop rows without a 'next year' and 'next co2'
        ret = ret.sort_values(['unit', 'year'])

        ret['nextCo2'] = ret.groupby('unit')['co2'].shift(-1)
        ret = ret[ret['year'].eq(ret.groupby('unit')['year'].shift(-1) - 1)].copy()
        ret = ret.dropna(subset=['nextCo2'])
        #ret = ret.drop(columns='year')
        
        # create hasPrevious flag
        ret['hasPrevious'] = ret[['previousCo2', 'previousSo2', 'previousNox']].notna().any(axis=1)
        return ret

    def split(self, sample: pd.DataFrame):
        # shift from year to rows so ratio of train:test is roughly 3:1
        share = sample['year'].value_counts().sort_index().cumsum() / len(sample)
        cut = share[share >= 0.75].index[0]
        # ensure at least one year of testing; preserve old code
        if cut == share.index[-1] and len(share) > 1:
            cut = share.index[-2]

        # years = sorted(sample['year'].unique())
        # cut = years[max(1, int(len(years) * 0.75)) - 1]
        self.cut = cut
        return sample[sample['year'] <= cut], sample[sample['year'] > cut]

    def eval(self, pred, test: pd.DataFrame) -> dict:
        groundT = test['nextCo2']
        res = groundT - pred
        nz = groundT != 0

        rows = test[['unit', 'year']].assign(actual=groundT, predicted=pred, residual=res)
        rows = rows.reindex(rows['residual'].abs().sort_values(ascending=False).index).head(8)

        # extract intended metrics from the given rows
        return {
            'count': len(groundT),
            'mae': mean_absolute_error(groundT, pred),
            'rmse': root_mean_squared_error(groundT, pred),
            'r2': r2_score(groundT, pred),
            'mape': float(np.mean(np.abs(res[nz] / groundT[nz])) * 100),
            'residuals': rows.to_dict('records')
        }

    def load(self, row):
        # rebuild from database stored row
        self.features = row.features
        self.ranges = row.ranges
        self.mean = row.parameters.get('mean')
        if row.path:
            self.pipeline = joblib.load(row.path)

    def predict(self, records: list) -> list:
        # mean models have no pipeline to execute
        if self.pipeline is None:
            return [self.mean] * len(records)

        # build each row for prediction; must match training column order
        rows = []
        for r in records:
            x = {k: r.get(k) for k in self.features if k != 'hasPrevious'}
            x['hasPrevious'] = any(r.get(k) is not None for k in ('previousCo2', 'previousSo2', 'previousNox'))
            rows.append(x)
        df = pd.DataFrame(rows, columns=self.features)

        # numeric value validation
        numeric = [c for c in self.features if c not in ('fuel', 'unitType', 'state', 'hasControls', 'hasPrevious')]
        df[numeric] = df[numeric].apply(pd.to_numeric, errors='coerce')
        return [float(p) for p in self.pipeline.predict(df)]

    def check(self, records: list, ranges: dict) -> list:
        labels = {'gross': 'Gross load', 'heatInput': 'Heat input', 'operatingTime': 'Operating time',
                  'previousCo2': 'Previous-year CO2', 'previousSo2': 'Previous-year SO2', 'previousNox': 'Previous-year NOx'}
        ret = []
        for r in records:
            bad = []
            for k, (lo, hi) in ranges.items():
                v = r.get(k)
                if isinstance(v, (int, float)) and (v < lo or v > hi):
                    bad.append(f"{labels[k]} outside training range ({lo:,.0f}\u2013{hi:,.0f}); extrapolation may be unreliable.")
            ret.append({'outOfRange': len(bad) > 0, 'warning': " ".join(bad) if bad else "Within stored training range."})
        return ret

    def train(self, type: str, base: pd.DataFrame=None):
        if type not in ('reg', 'ran'):
            raise ValueError('Invalid Model Type')
        if base is not None:
            self.df = base

        # create sample space and derive training and testing split from it
        sampleSpace = self.trainingSample()
        train, test = self.split(sampleSpace)

        # turn split into regression training
        trainY = train['nextCo2']
        trainX = train.drop(columns=['year', 'unit', 'nextCo2'])
        testX = test.drop(columns=['year', 'unit', 'nextCo2'])

        # collect values for model storage/metadata
        ranges = {c: [float(trainX[c].min()), float(trainX[c].max())] for c in ['gross','heatInput','operatingTime','previousCo2','previousSo2','previousNox']}
        self.features = list(trainX.columns)
        self.ranges = ranges
        path = Path('instance') / f'{type}_{uuid.uuid4().hex}.pkl'
        parameters = {
            'pipeline_version': 1,
            'imputer': 'median',
            'encoding': 'one-hot'
        }

        # train model and grab metrics from its prediction
        if type == 'reg':
            self.pipeline = make_pipeline(ColumnTransformer([('cat', OneHotEncoder(handle_unknown='ignore', sparse_output=False), ['fuel','unitType','state'])], remainder=SimpleImputer(strategy='median')), LinearRegression())
            self.pipeline.fit(trainX, trainY)

            # build parameters for export
            parameters['coefficients'] = self.pipeline[-1].coef_.tolist()
            parameters['intercept'] = float(self.pipeline[-1].intercept_)
        else:
            self.pipeline = make_pipeline(ColumnTransformer([('cat', OneHotEncoder(handle_unknown='ignore', sparse_output=False), ['fuel','unitType','state'])], remainder=SimpleImputer(strategy='median')), RandomForestRegressor(random_state=42))
            self.pipeline.fit(trainX, trainY)
            parameters['n_estimators'] = 100
            parameters['random_state'] = 42
        path.parent.mkdir(exist_ok=True)
        joblib.dump(self.pipeline, path)
        pred = self.pipeline.predict(testX)
        results = self.eval(pred, test)

        # return model data for caller to store in database
        names = {'reg': 'linear', 'ran': 'rf'}
        return {
                    'key': names[type],
                    'target': 'nextCo2',
                    'features': list(trainX.columns),
                    'parameters': parameters,
                    'metrics': {k: v for k, v in results.items() if k != 'residuals'},
                    'residuals': results['residuals'],
                    'ranges': ranges,
                    'trainPeriod': [int(train['year'].min()), int(train['year'].max())],
                    'testPeriod': [int(test['year'].min()), int(test['year'].max())],
                    'trainCount': len(train),
                    'testCount': len(test),
                    'path': str(path)
                }

    def meanBase(self, base: pd.DataFrame=None):
        if base is not None:
            self.df = base

        # create sample space and derive training and testing split
        sampleSpace = self.trainingSample()
        train, test = self.split(sampleSpace)
        mCo2 = train['nextCo2'].mean()
        parameters = {
            'mean': float(mCo2),
            'pipeline_version': 1
        }

        # use mean of Co2 in evaluation for baseline
        self.mean = float(mCo2)
        pred = np.full(len(test), mCo2)
        results = self.eval(pred, test)

        # return model data for storage
        return {
            'key': 'mean',
            'target': 'nextCo2',
            'parameters': parameters,
            'metrics': {k: v for k, v in results.items() if k != 'residuals'},
            'residuals': results['residuals'],
            'trainPeriod': [int(train['year'].min()), int(train['year'].max())],
            'testPeriod': [int(test['year'].min()), int(test['year'].max())],
            'trainCount': len(train),
            'testCount': len(test)
        }