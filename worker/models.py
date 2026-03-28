from pydantic import BaseModel
from typing import Optional


class AuthBearer(BaseModel):
    token: str

class AuthBasic(BaseModel):
    username: str
    password: str

class AuthApiKey(BaseModel):
    key: str
    value: str
    location: str = "header"  
class AuthConfig(BaseModel):
    type: str = "none"  
    bearer: Optional[AuthBearer] = None
    basic: Optional[AuthBasic] = None
    apikey: Optional[AuthApiKey] = None


class Assertion(BaseModel):
    id: str
    target: str      
    operator: str
    value: str | int | float
    path: Optional[str] = None
    headerName: Optional[str] = None


class VariableExtractor(BaseModel):
    name: str
    source: str
    path: str


class ScenarioStep(BaseModel):
    id: str
    name: str
    url: str
    method: str = "GET"
    headers: dict[str, str] = {}
    body: Optional[dict | list | str] = None
    extractors: list[VariableExtractor] = []
    assertions: list[Assertion] = []
    delayBefore: int = 0


class SLAThresholds(BaseModel):
    maxAvgResponseTime: Optional[float] = None
    maxP95ResponseTime: Optional[float] = None
    maxP99ResponseTime: Optional[float] = None
    maxErrorRate: Optional[float] = None
    minThroughput: Optional[float] = None
    maxResponseTime: Optional[float] = None


class EnvVariable(BaseModel):
    key: str
    value: str
    enabled: bool = True


class StressConfig(BaseModel):
    url: str = ""
    method: str = "GET"
    headers: dict[str, str] = {}
    body: Optional[dict | list | str] = None
    totalRequests: int = 100
    concurrency: int = 10
    rampUpTime: float = 0
    duration: float = 0
    requestDelay: float = 0
    timeout: float = 30000
    auth: AuthConfig = AuthConfig()
    assertions: list[Assertion] = []
    sla: SLAThresholds = SLAThresholds()
    envVariables: list[EnvVariable] = []
    warmUpRequests: int = 0
    scenario: list[ScenarioStep] = []
