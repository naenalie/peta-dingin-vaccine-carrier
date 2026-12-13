# Validation against PATH (2019) lab data

Cold life = hours until the centre vial passes +10 °C, ambient +43 °C. Wall U = 0.761 W/m²K is fitted on the −25 °C case only. "Predicted" uses a freezer film h = 8 W/m²K chosen before looking at the data; the last column uses h fitted on the three partial-freezing rows (so those three are fits, not predictions). Grid 4 mm.

| Water-pack preparation | Measured (h, mean ± sd) | Predicted (h) | Error (h) | With fitted freezer h (h) |
|---|---|---|---|---|
| beku25 (U fitted here) | 47.3 ± 0.9 | 47.3 | 0 by construction | 47.3 |
| beku10 | 42.9 ± 1.2 | 44.6 | +1.7 | 44.6 |
| parsial2 | 4.5 ± 1.1 | 9.4 | +4.9 | 3.0 |
| parsial4 | 7.9 ± 1.3 | 26.7 | +18.8 | 11.7 |
| parsial6 | 25.3 ± 2 | 45.0 | +19.8 | 21.5 |
| dingin5 | 0.2 ± 0.1 | 0.3 | +0.1 | 0.3 |

## Freezer assumption (partial freezing)

Best fit on the three partial cases: h = 4.5 W/m²K, RMSE 3.2 h. The app uses the fitted value.

| Freezer film h (W/m²K) | Case | Ice fraction after freezer | Simulated (h) | Measured (h) |
|---|---|---|---|---|
| 4 | parsial2 | 1 % | 2.0 | 4.5 |
| 4 | parsial4 | 23 % | 9.8 | 7.9 |
| 4 | parsial6 | 47 % | 18.2 | 25.3 |
| 4.5 | parsial2 | 3 % | 3.0 | 4.5 |
| 4.5 | parsial4 | 29 % | 11.7 | 7.9 |
| 4.5 | parsial6 | 55 % | 21.5 | 25.3 |
| 8 | parsial2 | 23 % | 9.4 | 4.5 |
| 8 | parsial4 | 68 % | 26.7 | 7.9 |
| 8 | parsial6 | 100 % | 45.0 | 25.3 |

## Vial position

| Packs | Vial | Lowest vial temp (°C) | Hours below 0 °C |
|---|---|---|---|
| beku25 | Tengah | -3.7 | 2.6 |
| beku25 | Sudut | -18.8 | 4.6 |
| beku10 | Tengah | 1.6 | 0.0 |
| beku10 | Sudut | -3.1 | 1.9 |
