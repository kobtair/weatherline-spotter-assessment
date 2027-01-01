from django.urls import path
from .views import health, places, compare
urlpatterns=[path("api/health",health),path("api/places",places),path("api/compare",compare)]
