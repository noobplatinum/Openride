import React, { useState, useEffect } from "react";
import Gun from "gun";
import "gun/sea";

// --- Gun setup ---
const gun = Gun({
  peers: ["https://gun-manhattan.herokuapp.com/gun"] // public relay for demo
});

const user = gun.user();

// --- Helpers ---
function fileToBase64(file) {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.readAsDataURL(file);
    reader.onload = () => resolve(reader.result);
  });
}

function resizeImage(file, maxSize = 256) {
  return new Promise((resolve) => {
    const img = new Image();
    const reader = new FileReader();
    reader.onload = (e) => {
      img.src = e.target.result;
    };

    img.onload = () => {
      const canvas = document.createElement("canvas");
      const ctx = canvas.getContext("2d");

      let { width, height } = img;
      const scale = Math.min(maxSize / width, maxSize / height);
      width *= scale;
      height *= scale;

      canvas.width = width;
      canvas.height = height;
      ctx.drawImage(img, 0, 0, width, height);

      resolve(canvas.toDataURL("image/jpeg", 0.7));
    };

    reader.readAsDataURL(file);
  });
}

export default function App() {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [loggedIn, setLoggedIn] = useState(false);
  const [pubKey, setPubKey] = useState("");
  const [viewUsername, setViewUsername] = useState("");
  const [viewAvatar, setViewAvatar] = useState(null);

  // --- Auth ---
  const signUp = async () => {
    user.create(username, password, (ack) => {
      if (ack.err) return alert(ack.err);
      alert("User created! Now login.");
    });
  };

  const login = async () => {
    user.auth(username, password, (ack) => {
      if (ack.err) return alert(ack.err);
      setLoggedIn(true);
      setPubKey(user.is.pub);
    });
  };

  // --- Upload avatar ---
  const uploadAvatar = async (e) => {
    const file = e.target.files[0];
    if (!file) return;

    const resized = await resizeImage(file);

    user.get("profile").put({ avatar: resized }, (ack) => {
      if (ack.err) alert("Upload failed");
      else alert("Avatar uploaded!");
    });
  };

  // --- Find avatar by username ---
  const fetchAvatar = () => {
    gun.get("~@" + viewUsername).once((data) => {
      if (!data) return alert("User not found");

      const pub = Object.keys(data)[1]; // extract pub key

      gun.get(pub)
        .get("profile")
        .get("avatar")
        .once((avatar) => {
          if (!avatar) alert("No avatar found");
          setViewAvatar(avatar);
        });
    });
  };

  return (
    <div className="min-h-screen bg-gray-100 flex items-center justify-center p-6">
      <div className="bg-white p-8 rounded-2xl shadow-xl w-full max-w-xl space-y-6">
        <h1 className="text-2xl font-bold text-center">Gun Avatar Demo</h1>

        {!loggedIn && (
          <div className="space-y-3">
            <input
              className="border p-2 w-full"
              placeholder="Username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
            />
            <input
              className="border p-2 w-full"
              type="password"
              placeholder="Password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            <div className="flex gap-2">
              <button className="bg-blue-500 text-white px-4 py-2 rounded" onClick={signUp}>
                Sign Up
              </button>
              <button className="bg-green-500 text-white px-4 py-2 rounded" onClick={login}>
                Login
              </button>
            </div>
          </div>
        )}

        {loggedIn && (
          <div className="space-y-3">
            <p className="text-sm">Logged in pub key: {pubKey}</p>
            <input type="file" onChange={uploadAvatar} />
          </div>
        )}

        <hr />

        <div className="space-y-3">
          <h2 className="font-semibold">View avatar by username</h2>
          <input
            className="border p-2 w-full"
            placeholder="Enter username"
            value={viewUsername}
            onChange={(e) => setViewUsername(e.target.value)}
          />
          <button className="bg-purple-500 text-white px-4 py-2 rounded" onClick={fetchAvatar}>
            Fetch Avatar
          </button>

          {viewAvatar && (
            <img src={viewAvatar} alt="avatar" className="w-40 h-40 rounded-full mx-auto" />
          )}
        </div>
      </div>
    </div>
  );
}
