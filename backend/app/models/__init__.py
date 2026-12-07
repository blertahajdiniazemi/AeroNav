"""All ORM models. Importing this module registers every table on `Base.metadata`."""
from app.models.airports import (
    Airport,
    AirportFacility,
    AirportGate,
    FacilityCategory,
    FacilityTranslation,
    Floor,
    FloorConnection,
    MapGeometry,
    NavigationEdge,
    NavigationNode,
    SecurityCheckpoint,
    SecurityZone,
    Terminal,
)
from app.models.analytics import AirportResearch, AnalyticsEvent, AuditLog
from app.models.base import Base
from app.models.community import CommunityReport, ModerationReview
from app.models.flights import Flight, FlightUpdate
from app.models.partners import AirportPartner, CommercialPartner, SponsoredListing
from app.models.users import FavoriteAirport, Notification, Role, SavedTrip, User, UserPreference
from app.models.versions import DataImport, DataLicense, MapPackage, MapSource, MapVersion

__all__ = [
    "Base",
    "Airport", "AirportFacility", "AirportGate", "FacilityCategory", "FacilityTranslation", "Floor", "FloorConnection",
    "MapGeometry", "NavigationEdge", "NavigationNode", "SecurityCheckpoint", "SecurityZone", "Terminal",
    "AirportResearch", "AnalyticsEvent", "AuditLog",
    "CommunityReport", "ModerationReview",
    "Flight", "FlightUpdate",
    "AirportPartner", "CommercialPartner", "SponsoredListing",
    "FavoriteAirport", "Notification", "Role", "SavedTrip", "User", "UserPreference",
    "DataImport", "DataLicense", "MapPackage", "MapSource", "MapVersion",
]
