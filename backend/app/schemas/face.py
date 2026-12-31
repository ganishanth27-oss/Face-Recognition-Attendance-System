from typing import List, Optional
from pydantic import BaseModel, Field


class FaceSampleInput(BaseModel):
    image_base64: str = Field(..., description="Base64-encoded image (data URL or raw base64)")
    angle_label: str = Field(default="front", description="front, left, right, expression")


class DetectFaceRequest(BaseModel):
    image_base64: str


class RegisterFaceRequest(BaseModel):
    student_id: str
    samples: List[FaceSampleInput] = Field(..., min_length=1, max_length=12)
    replace_existing: bool = False


class RecognizeFaceRequest(BaseModel):
    session_id: Optional[str] = None
    class_id: str
    section_id: str
    images_base64: List[str] = Field(..., min_length=1, max_length=5)
    stage_id: Optional[str] = None
    auto_mark: bool = False
