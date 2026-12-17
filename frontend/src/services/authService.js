// frontend/src/services/authService.js
import apiClient from "../shared/api/apiClient";
export const createHotel = (data) => apiClient.post("/auth/create-hotel", data);



