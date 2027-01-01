from django.urls import path

from .views import compare, health, places

urlpatterns = [
    path("api/health", health),
    path("api/places", places),
    path("api/compare", compare),
]
