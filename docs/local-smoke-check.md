# Bibliogram local smoke check

Run this short check after changing setup, the reader, or a service. Use a local database and seeded books, not a production account or personal messages.

## Bring up the catalog

1. Follow [First-time setup](../README.md#first-time-setup), then start the services and web reader from [Run](../README.md#run). Keep each service in its own terminal. Copy environment examples locally; don't commit environment files or model artifacts.
2. Request `http://localhost:4000/health` and `http://localhost:4000/shelves`. The first is the gateway's health route; the second confirms the catalog can actually be read. If the shelves are empty, check that the seed and the gateway use the same Books database.
3. Open the Expo web URL printed in the terminal. Find a seeded title, open its detail page, and select **Read book**. Confirm the table of contents and original chapter text open.

## Check the affected feature

| Change | Quick check |
| --- | --- |
| Translation | Pick Hindi on a short chapter. Confirm translated text appears, then switch back to Original. |
| Summary | Request a gist for a seeded book and check that the completed result opens. Check the summary service's `/health` and logs if the job stalls. |
| Recommendations | Open **More like this** from a seeded title. Check the recommendation service's `/health` and its local artifacts if suggestions do not load. |
| Phone access | Use the computer's LAN address as the gateway URL, not the phone's `localhost`. See [Expo Go setup](../README.md#app-on-a-phone-expo-go). |

Record which checks passed and which services or devices you did not test.
