// Welcome modal: close it when the member presses "Got it".
const t = window.TrelloPowerUp.iframe();
document.getElementById("done").addEventListener("click", () => t.closeModal());
